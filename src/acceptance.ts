import { z } from 'zod';
import { contentHash, prepareDelivery, DigestSchema, IdentifierSchema } from '@code-agent/worker-contracts';
import { captureContext } from '@code-agent/worker-runtime';
import { createDeliveryState, requestHash, validateRequest, validateResult } from './contracts.js';
import { reviewJob } from './execution.js';
import { AssessmentSchema } from './review-schema.js';
import { reviewContext, readinessAssessment, evaluateAssessment } from './review-policy.js';

const count = z.number().int().min(0).nullable();
const ExecutionSchema = z.strictObject({
  runId: IdentifierSchema, host: z.enum(['codex', 'claude']), requestedModel: IdentifierSchema,
  hostVersion: IdentifierSchema, sessionId: IdentifierSchema, turnId: IdentifierSchema.nullable(),
  startedAt: z.iso.datetime(), finishedAt: z.iso.datetime(), promptHash: DigestSchema, outputHash: DigestSchema,
  exitCode: z.literal(0), usage: z.strictObject({ inputTokens: count, outputTokens: count }),
});
export const ReviewExecutionSchema = z.strictObject({
  schema: z.literal('agent-review.execution'), schemaVersion: z.literal(2), reviewPolicyVersion: z.literal(1),
  origin: z.enum(['model', 'input-check']), modelCalled: z.boolean(),
  verification: z.unknown(), execution: ExecutionSchema.nullable(),
  assessment: AssessmentSchema, assessmentHash: DigestSchema, result: z.unknown(), acceptance: z.literal('pending'),
});
function mismatch(): never { throw new Error('실행 봉투와 근거 평가·파생 결과가 일치하지 않습니다.'); }
/** 호출자가 직접 실행해 받은 봉투를 재검증한다. JSON만으로 호스트 실행을 인증하지 않는다. */
export function prepareExecutionAcceptance(input: unknown, output: unknown, current: unknown, policy: unknown) {
  const request = validateRequest(input);
  if (request.schemaVersion !== 2) mismatch();
  const envelope = ReviewExecutionSchema.parse(output);
  const result = validateResult(request, envelope.result);
  if (result.schemaVersion !== 2) mismatch();
  const proposal = prepareDelivery(createDeliveryState(request).identity,
    { resultId: result.resultId, resultHash: contentHash(envelope) }, current);
  const captured = captureContext(requestHash(request), request.artifacts, policy, 1024 * 1024);
  const context = reviewContext(request, captured.documents);
  const evaluated = evaluateAssessment(context, envelope.assessment);
  if (envelope.assessmentHash !== evaluated.assessmentHash ||
      contentHash(envelope.verification) !== contentHash(captured.verification)) mismatch();
  const expected = { ...evaluated.payload, schema: result.schema, schemaVersion: 2,
    requestId: request.requestId, projectId: request.projectId, inputHash: requestHash(request),
    resultId: result.resultId, binding: request.binding, kind: request.kind, subjectHash: request.subjectHash };
  if (contentHash(result) !== contentHash(expected)) mismatch();
  if (envelope.origin === 'model') {
    const execution = envelope.execution;
    if (!envelope.modelCalled || !execution || context.gaps.length ||
        execution.runId !== result.resultId || execution.promptHash !== contentHash(reviewJob(request, context, captured.documents)) || execution.outputHash !== contentHash(envelope.assessment) ||
        Date.parse(execution.finishedAt) < Date.parse(execution.startedAt) ||
        (execution.host === 'codex' && execution.turnId === null)) mismatch();
  } else if (envelope.modelCalled || envelope.execution !== null || !context.gaps.length ||
      contentHash(envelope.assessment) !== contentHash(readinessAssessment(context))) mismatch();
  return { ...proposal, envelopeHash: contentHash(envelope), result, assessment: evaluated.assessment };
}
