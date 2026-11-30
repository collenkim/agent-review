import { readFileSync } from 'node:fs';
import { execute } from '../../dist/src/index.js';
import { loadExample } from '../review/load.mjs';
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
    const { request, policy } = loadExample('implementation');
    const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
    output(await execute(request, policy, config, controller.signal));
  } catch (error) {
    output({ status: 'error', code: error.code ?? 'invalid-input' });
    process.exitCode = 1;
  } finally {
    process.off('SIGINT', cancel); process.off('SIGTERM', cancel);
  }
}
