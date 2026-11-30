import { z } from 'zod';

const text = z.string().min(1).max(8192).regex(/\S/);
const id = z.string().min(1).max(200).regex(/\S/);
const ids = z.array(id).min(1).max(256);
export const CitationSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('lines'), artifactId: id,
    startLine: z.number().int().min(1).max(1000000), endLine: z.number().int().min(1).max(1000000),
    quote: text,
  }),
  z.strictObject({ type: z.literal('verification'), artifactId: id, checkId: id }),
]);
const evidence = z.array(CitationSchema).max(32);
export const AssessmentSchema = z.strictObject({
  schema: z.literal('agent-review.assessment'), schemaVersion: z.literal(1),
  criteria: z.array(z.strictObject({
    criterionId: id, outcome: z.enum(['no-issue', 'issue', 'needs-context']), explanation: text, evidence,
  })).min(1).max(256),
  findings: z.array(z.strictObject({
    id, severity: z.enum(['blocking', 'advisory']), criterionIds: ids,
    description: text, impact: text, recommendation: text, evidence: evidence.min(1),
  })).max(256),
  questions: z.array(z.strictObject({ id, criterionIds: ids, question: text, reason: text })).max(256),
});
export const VerificationRecordSchema = z.strictObject({
  schema: z.literal('agent-review.verification'), schemaVersion: z.literal(1),
  subjectHash: z.string().regex(/^[a-f0-9]{64}$/), inputHash: z.string().regex(/^[a-f0-9]{64}$/),
  checks: z.array(z.strictObject({
    id, criterionIds: ids, status: z.enum(['PASS', 'FAIL', 'NOT_RUN', 'SKIP']),
    command: text, summary: text,
  })).min(1).max(256),
});
export type Assessment = z.infer<typeof AssessmentSchema>;
export type Citation = z.infer<typeof CitationSchema>;
export type VerificationRecord = z.infer<typeof VerificationRecordSchema>;
export class ReviewError extends Error {
  constructor(readonly code: 'review-input-invalid' | 'review-assessment-invalid' | 'review-reference-invalid' |
    'review-evidence-mismatch' | 'review-verdict-conflict') {
    const messages = {
      'review-input-invalid': '리뷰 입력의 개수와 식별자 한도를 확인하세요.',
      'review-assessment-invalid': '기준별 리뷰 근거의 형식을 확인하세요.',
      'review-reference-invalid': '리뷰의 기준·자료·질문·지적 참조가 일치하지 않습니다.',
      'review-evidence-mismatch': '리뷰 인용이 검증된 자료의 줄 또는 실행 기록과 일치하지 않습니다.',
      'review-verdict-conflict': '판정과 근거·지적·자료 부족 상태가 일치하지 않습니다.',
    };
    super(messages[code]); this.name = 'ReviewError';
  }
}
export const reviewCapabilities = {
  policyVersion: 1, assessmentVersions: [1], executionVersions: [2],
  criterionCoverage: 'complete-ledger', citations: ['exact-lines', 'verification-check'],
  verdictOwner: 'worker', verificationRecordVersions: [1],
  missingInputs: 'needs-context-without-model', liveQualityValidated: false,
} as const;
