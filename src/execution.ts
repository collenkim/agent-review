import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ContractError } from '@code-agent/worker-contracts';
import { captureContext, executeJson, hostConfig, RuntimeError, type HostResult } from '@code-agent/worker-runtime';
import { validateRequest, validateResult, requestHash } from './contracts.js';
import { AssessmentSchema } from './review-schema.js';
import { reviewContext, readinessAssessment, evaluateAssessment, documentLines } from './review-policy.js';

export { AssessmentSchema as ReviewDraftSchema } from './review-schema.js';
function currentRequest(input: unknown) {
  const request = validateRequest(input);
  if (request.schemaVersion !== 2) throw new ContractError('unsupported-handoff-version', '근거 리뷰에는 v2 요청이 필요합니다.');
  return request;
}
export function verifyAssessment(input: unknown, assessment: unknown, policy: unknown) {
  const request = currentRequest(input);
  const captured = captureContext(requestHash(request), request.artifacts, policy, 1024 * 1024);
  const evaluated = evaluateAssessment(reviewContext(request, captured.documents), assessment);
  return { reviewPolicyVersion: 1, verification: captured.verification, ...evaluated };
}
export function reviewJob(request: ReturnType<typeof currentRequest>, context: ReturnType<typeof reviewContext>, documents: ReturnType<typeof captureContext>['documents']) {
  const roleFile = request.kind === 'plan' ? 'plan-review' : 'implementation-review';
  const role = readFileSync(new URL('../../roles/' + roleFile + '.md', import.meta.url), 'utf8');
  const policyInstructions = readFileSync(new URL('../../roles/evidence-policy.md', import.meta.url), 'utf8');
  return { instructions: role + '\n\n' + policyInstructions,
    input: { request, reviewPolicyVersion: 1, documents: documents.map(({ text, ...reference }) => ({ ...reference, lineStart: 1, lines: documentLines(text) })), verificationChecks: context.checks },
    outputSchema: z.toJSONSchema(AssessmentSchema, { target: 'draft-7' }) };
}
/** 실제 호스트와 같은 포맷을 기준으로 배정 전 바이트 수를 반환한다. */
export function dispatchSize(input: unknown, policy: unknown) {
  const request = currentRequest(input);
  const captured = captureContext(requestHash(request), request.artifacts, policy, 1024 * 1024);
  const context = reviewContext(request, captured.documents);
  if (context.gaps.length) return { verification: captured.verification, promptBytes: null };
  const job = reviewJob(request, context, captured.documents);
  return { verification: captured.verification, promptBytes: Buffer.byteLength(JSON.stringify(job.input)) +
    Buffer.byteLength(job.instructions) + Buffer.byteLength(JSON.stringify(job.outputSchema)) };
}

export async function execute(input: unknown, policy: unknown, configValue: unknown, signal?: AbortSignal) {
  const request = currentRequest(input);
  const config = hostConfig(configValue);
  if (signal?.aborted) throw new RuntimeError('host-cancelled');
  const hash = requestHash(request);
  const captured = captureContext(hash, request.artifacts, policy, config.maxPromptBytes);
  const context = reviewContext(request, captured.documents);
  let host: HostResult | null = null;
  let assessment: unknown;
  if (context.gaps.length) {
    assessment = readinessAssessment(context);
  } else {
    host = await executeJson(config, reviewJob(request, context, captured.documents), signal);
    assessment = host.output;
  }
  const evaluated = evaluateAssessment(context, assessment);
  const result = validateResult(request, {
    ...evaluated.payload, schema: 'agent-review.result', schemaVersion: 2,
    requestId: request.requestId, projectId: request.projectId, inputHash: hash,
    resultId: host?.execution.runId ?? randomUUID(), binding: request.binding, kind: request.kind, subjectHash: request.subjectHash,
  });
  return { schema: 'agent-review.execution', schemaVersion: 2, reviewPolicyVersion: 1,
    origin: host ? 'model' as const : 'input-check' as const, modelCalled: host !== null,
    verification: captured.verification, execution: host?.execution ?? null,
    assessment: evaluated.assessment, assessmentHash: evaluated.assessmentHash,
    result, acceptance: 'pending' as const };
}
