#!/usr/bin/env node
import { ArtifactError, verifyRequestArtifacts, verifyResultArtifacts, prepareVerifiedAcceptance } from './artifacts.js';
import { RuntimeError, preflight } from '@code-agent/worker-runtime';
import { ReviewError } from './review-schema.js';
import { prepareExecutionAcceptance } from './acceptance.js';
import { createDeliveryState } from './contracts.js';
import { execute, verifyAssessment } from './execution.js';
import { readFileSync } from 'node:fs';
import { capabilities, ContractError, prepareAcceptance, validateRequest, validateResult } from './contracts.js';

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const output = (value: unknown) => process.stdout.write(JSON.stringify(value) + '\n');
async function run(args: string[]): Promise<number> {
  const [command, ...paths] = args;
  if ((command === undefined || command === 'help' || command === '--help') && !paths.length) {
    output({ commands: ['capabilities', 'validate-request <request.json>', 'validate-result <request.json> <result.json>',
      'prepare-acceptance <request.json> <result.json> <delivery-state.json>',
      'verify-request <request.json> <policy.json>', 'verify-result <request.json> <result.json> <policy.json>',
      'prepare-verified-acceptance <request.json> <result.json> <delivery-state.json> <policy.json>',
      'prepare-dispatch <request.json> <policy.json>', 'prepare-execution-acceptance <request.json> <execution.json> <delivery-state.json> <policy.json>',
      'preflight <host.json>', 'execute <request.json> <policy.json> <host.json>', 'verify-assessment <request.json> <assessment.json> <policy.json>'] });
  } else if (command === 'prepare-dispatch' && paths.length === 2) {
    const request = readJson(paths[0]);
    output({ status: 'prepared', delivery: createDeliveryState(request), verification: verifyRequestArtifacts(request, readJson(paths[1])) });
  } else if (command === 'prepare-execution-acceptance' && paths.length === 4) {
    output({ status: 'eligible', validation: 'execution-evidence-delivery', ...prepareExecutionAcceptance(readJson(paths[0]), readJson(paths[1]), readJson(paths[2]), readJson(paths[3])) });
  } else if (command === 'preflight' && paths.length === 1) {
    output({ status: 'ready', validation: 'host-version-only', ...await preflight(readJson(paths[0])) });
  } else if (command === 'verify-assessment' && paths.length === 3) {
    output({ status: 'verified', validation: 'review-evidence', ...verifyAssessment(readJson(paths[0]), readJson(paths[1]), readJson(paths[2])) });
  } else if (command === 'execute' && paths.length === 3) {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    process.once('SIGINT', cancel); process.once('SIGTERM', cancel);
    try {
      const result = await execute(readJson(paths[0]), readJson(paths[1]), readJson(paths[2]), controller.signal);
      output({ status: result.modelCalled ? 'executed' : 'needs-context', validation: result.modelCalled ? 'review-evidence' : 'review-readiness', ...result });
    }
    finally { process.off('SIGINT', cancel); process.off('SIGTERM', cancel); }
  } else if (command === 'capabilities' && !paths.length) {
    output(capabilities);
  } else if (command === 'validate-request' && paths.length === 1) {
    output({ status: 'valid', requestId: validateRequest(readJson(paths[0])).requestId, validation: 'contract-only' });
  } else if (command === 'validate-result' && paths.length === 2) {
    output({ status: 'valid', requestId: validateResult(readJson(paths[0]), readJson(paths[1])).requestId, validation: 'contract-only' });
  } else if (command === 'verify-request' && paths.length === 2) {
    output({ status: 'verified', validation: 'artifact-content', verification: verifyRequestArtifacts(readJson(paths[0]), readJson(paths[1])) });
  } else if (command === 'verify-result' && paths.length === 3) {
    output({ status: 'verified', validation: 'artifact-content', verification: verifyResultArtifacts(readJson(paths[0]), readJson(paths[1]), readJson(paths[2])) });
  } else if (command === 'prepare-verified-acceptance' && paths.length === 4) {
    const proposal = prepareVerifiedAcceptance(readJson(paths[0]), readJson(paths[1]), readJson(paths[2]), readJson(paths[3]));
    output({ status: 'eligible', validation: 'delivery-and-artifact-content', ...proposal });
  } else if (command === 'prepare-acceptance' && paths.length === 3) {
    const proposal = prepareAcceptance(readJson(paths[0]), readJson(paths[1]), readJson(paths[2]));
    output({ status: 'eligible', validation: 'delivery-contract-only', ...proposal });
  } else {
    output({ status: 'error', code: 'usage', message: 'help로 명령과 인자를 확인하세요.' });
    return 2;
  }
  return 0;
}
try {
  process.exitCode = await run(process.argv.slice(2));
} catch (error) {
  const fileError = ['ENOENT', 'EACCES', 'EPERM'].includes((error as NodeJS.ErrnoException).code ?? '');
  // 입력 본문과 파일 경로를 오류 메시지에 복사하지 않는다.
  output({ status: 'error', code: (error instanceof ContractError || error instanceof ArtifactError || error instanceof RuntimeError || error instanceof ReviewError) ? error.code : fileError ? 'input-unreadable' : 'invalid-contract',
    message: (error instanceof ContractError || error instanceof ArtifactError || error instanceof RuntimeError || error instanceof ReviewError) ? error.message : fileError ? '입력 파일을 읽을 수 없습니다.' : 'JSON 형식과 요청·결과의 연결을 확인하세요.' });
  process.exitCode = fileError ? 3 : 1;
}
