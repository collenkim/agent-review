import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { requestHash, execute } from '../../dist/src/index.js';
const output = value => process.stdout.write(JSON.stringify(value) + '\n');
if (process.env.CODE_AGENT_LIVE_EVAL !== '1') {
  output({ status: 'NOT_RUN', reason: '실제 모델 검증은 CODE_AGENT_LIVE_EVAL=1 수동 설정이 필요합니다.' });
} else if (process.argv.length !== 3) {
  output({ status: 'error', code: 'usage', message: 'run.mjs <host.json>' });
  process.exitCode = 2;
} else {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once('SIGINT', cancel); process.once('SIGTERM', cancel);
  try {
    const request = JSON.parse(readFileSync(new URL('../artifacts/request.json', import.meta.url), 'utf8'));
    const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
    const policy = {
      schema: 'agent-worker.artifact-policy', schemaVersion: 1, requestHash: requestHash(request),
      limits: { maxFileBytes: 8192, maxTotalBytes: 32768 },
      projects: [{ projectId: 'sample-project', root: fileURLToPath(new URL('../../', import.meta.url)),
        inputs: [{ path: 'examples/artifacts/input.md', type: 'file', revision: 'example-v1' }], outputs: [] }],
    };
    output(await execute(request, policy, config, controller.signal));
  } catch (error) {
    output({ status: 'error', code: error.code ?? 'invalid-input' });
    process.exitCode = 1;
  } finally {
    process.off('SIGINT', cancel); process.off('SIGTERM', cancel);
  }
}
