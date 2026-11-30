import { ContractError } from '@code-agent/worker-contracts';
import { verifyArtifactSets } from '@code-agent/worker-contracts/artifacts';
import { validateRequest, validateResult, requestHash, prepareAcceptance } from './contracts.js';
export { ArtifactError, ArtifactPolicySchema, type ArtifactPolicy, type ArtifactVerification } from '@code-agent/worker-contracts/artifacts';

function currentRequest(input: unknown) {
  const request = validateRequest(input);
  if (request.schemaVersion !== 2) throw new ContractError('unsupported-handoff-version', '파일 검증에는 v2 요청이 필요합니다.');
  return request;
}
export function verifyRequestArtifacts(input: unknown, policy: unknown) {
  const request = currentRequest(input);
  return verifyArtifactSets({ requestHash: requestHash(request), inputs: request.artifacts, outputs: [] }, policy);
}
export function verifyResultArtifacts(input: unknown, output: unknown, policy: unknown) {
  const request = currentRequest(input);
  const result = validateResult(request, output);
  void result;
  return verifyArtifactSets({ requestHash: requestHash(request), inputs: request.artifacts, outputs: [] }, policy);
}
export function prepareVerifiedAcceptance(input: unknown, output: unknown, current: unknown, policy: unknown) {
  // 현재 배정·중복부터 대조한다. 파일 검사 뒤에도 호출자의 저장 직전 CAS가 필요하다.
  const proposal = prepareAcceptance(input, output, current);
  const verification = verifyResultArtifacts(input, output, policy);
  return { ...proposal, verification };
}
