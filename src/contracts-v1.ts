import { createHash } from 'node:crypto';
import { z } from 'zod';

const text = z.string().trim().min(1);
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const repoPath = text.refine(value =>
  !value.includes('\\') && !value.includes(':') && !value.startsWith('/') &&
  !/[\x00-\x1f]/.test(value) && value.split('/').every(part => part !== '' && part !== '.' && part !== '..'),
  '저장소 기준 상대 경로를 슬래시로 적어야 합니다.',
);

// 형식만 확인한다. 파일을 읽거나 접근 권한을 부여하지 않는다.
export const ArtifactSchema = z.strictObject({
  id: text, projectId: text,
  kind: z.enum(['request', 'policy', 'contract', 'code', 'requirements', 'design', 'plan', 'test-spec', 'verification', 'diff']),
  path: repoPath, revision: text, sha256: digest,
});
export type Artifact = z.infer<typeof ArtifactSchema>;
const QuestionSchema = z.strictObject({ id: text, question: text, reason: text });

export const ReviewRequestSchema = z.strictObject({
  schema: z.literal('agent-review.request'), schemaVersion: z.literal(1),
  requestId: text, projectId: text, kind: z.enum(['plan', 'implementation']), subjectHash: digest,
  criteria: z.array(z.strictObject({ id: text, description: text })).min(1),
  artifacts: z.array(ArtifactSchema).min(1),
});
export const ReviewResultSchema = z.strictObject({
  schema: z.literal('agent-review.result'), schemaVersion: z.literal(1),
  requestId: text, inputHash: digest, kind: z.enum(['plan', 'implementation']), subjectHash: digest,
  status: z.enum(['no-findings', 'changes-requested', 'needs-context']),
  checkedCriteria: z.array(text),
  findings: z.array(z.strictObject({
    id: text, severity: z.enum(['blocking', 'advisory']),
    criterionIds: z.array(text).min(1), artifactIds: z.array(text).min(1), description: text,
  })),
  questions: z.array(QuestionSchema),
});
export type ReviewRequest = z.infer<typeof ReviewRequestSchema>;
export type ReviewResult = z.infer<typeof ReviewResultSchema>;

export function validateRequest(value: unknown): ReviewRequest {
  const request = ReviewRequestSchema.parse(value);
  for (const entries of [request.criteria, request.artifacts]) {
    if (new Set(entries.map(item => item.id)).size !== entries.length) throw new Error('입력 ID가 중복됐습니다.');
  }
  return request;
}
export function requestHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(validateRequest(value))).digest('hex');
}
export function validateResult(input: unknown, output: unknown): ReviewResult {
  const request = validateRequest(input);
  const result = ReviewResultSchema.parse(output);
  if (result.requestId !== request.requestId || result.kind !== request.kind ||
      result.subjectHash !== request.subjectHash || result.inputHash !== requestHash(request)) {
    throw new Error('결과가 현재 검토 대상에 연결되지 않았습니다.');
  }
  const criteria = new Set(request.criteria.map(item => item.id));
  const artifacts = new Set(request.artifacts.map(item => item.id));
  if (new Set(result.checkedCriteria).size !== result.checkedCriteria.length || result.checkedCriteria.some(id => !criteria.has(id))) {
    throw new Error('검토 기준 참조가 잘못됐습니다.');
  }
  for (const entries of [result.findings, result.questions]) {
    if (new Set(entries.map(item => item.id)).size !== entries.length) throw new Error('결과 ID가 중복됐습니다.');
  }
  for (const finding of result.findings) {
    if (finding.criterionIds.some(id => !criteria.has(id)) || finding.artifactIds.some(id => !artifacts.has(id))) {
      throw new Error('입력에 없는 기준이나 근거를 참조합니다.');
    }
  }
  if (result.status === 'needs-context') {
    if (!result.questions.length) throw new Error('빠진 근거를 질문으로 반환해야 합니다.');
  } else {
    if (result.questions.length || result.checkedCriteria.length !== criteria.size) throw new Error('미검토 기준이나 자료 부족은 needs-context여야 합니다.');
    if ((result.status === 'no-findings') !== (result.findings.length === 0)) throw new Error('판정과 지적 목록이 일치하지 않습니다.');
  }
  return result;
}
export const capabilities = {
  schema: 'agent-review.capabilities', schemaVersion: 1, roles: ['plan', 'implementation'],
  commands: ['capabilities', 'validate-request', 'validate-result'],
  validation: 'contract-only', modelExecution: false,
  integrations: { masterAgent: false, codeAgent: false, agentKnowledge: false, agentPlanning: false },
} as const;
