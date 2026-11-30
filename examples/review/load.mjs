import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { requestHash } from '../../dist/src/index.js';
export function loadExample(kind) {
  if (!['plan', 'implementation'].includes(kind)) throw new Error('Unsupported example');
  const request = JSON.parse(readFileSync(new URL(kind + '/request.json', import.meta.url), 'utf8'));
  const assessment = JSON.parse(readFileSync(new URL(kind + '/assessment.json', import.meta.url), 'utf8'));
  const filenames = ['requirements.md', 'plan.md', 'test-spec.md', ...(kind === 'implementation' ? ['cancel.mjs', 'verification.json'] : [])];
  const policy = {
    schema: 'agent-worker.artifact-policy', schemaVersion: 1, requestHash: requestHash(request),
    limits: { maxFileBytes: 16384, maxTotalBytes: 65536 },
    projects: [{ projectId: 'sample-project', root: fileURLToPath(new URL('../../', import.meta.url)),
      inputs: filenames.map(name => ({ path: 'examples/review/' + kind + '/' + name, type: 'file', revision: 'example-review-v1' })), outputs: [] }],
  };
  return { request, assessment, policy };
}
