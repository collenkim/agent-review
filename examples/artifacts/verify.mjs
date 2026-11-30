import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { requestHash, prepareVerifiedAcceptance } from '../../dist/src/index.js';

const read = name => JSON.parse(readFileSync(new URL(name + '.json', import.meta.url), 'utf8'));
const request = read('request');
const policy = {
  schema: 'agent-worker.artifact-policy', schemaVersion: 1, requestHash: requestHash(request),
  limits: { maxFileBytes: 8192, maxTotalBytes: 32768 },
  projects: [{
    projectId: 'sample-project', root: fileURLToPath(new URL('../../', import.meta.url)),
    inputs: [{ path: 'examples/artifacts/input.md', type: 'file', revision: 'example-v1' }],
    outputs: [],
  }],
};
try {
  const proposal = prepareVerifiedAcceptance(request, read('result'), read('delivery-state'), policy);
  process.stdout.write(JSON.stringify({ status: 'eligible', validation: 'delivery-and-artifact-content', ...proposal }) + '\n');
} catch (error) {
  process.stdout.write(JSON.stringify({ status: 'error', code: error.code ?? 'invalid-contract' }) + '\n');
  process.exitCode = 1;
}
