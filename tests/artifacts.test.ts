import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve, isAbsolute, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { ArtifactError, type ArtifactPolicy } from '@code-agent/worker-contracts/artifacts';
import { ContractError } from '@code-agent/worker-contracts';
import { validateRequest, validateResult, requestHash, createDeliveryState, capabilities } from '../src/contracts.js';
import { verifyRequestArtifacts, verifyResultArtifacts, prepareVerifiedAcceptance } from '../src/artifacts.js';

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'agent-review-files-'));
  t.after(() => {
    const delta = relative(resolve(tmpdir()), resolve(root));
    assert.ok(delta && !isAbsolute(delta) && delta !== '..' && !delta.startsWith('..' + sep));
    rmSync(root, { recursive: true, force: true });
  });
  const request = JSON.parse(readFileSync(new URL('../../examples/v2/request.json', import.meta.url), 'utf8'));
  const result = JSON.parse(readFileSync(new URL('../../examples/v2/result.json', import.meta.url), 'utf8'));
  const projectIds = new Set<string>();
  const inputPaths: Record<string, string[]> = {};
  const outputPaths: Record<string, string[]> = {};
  for (const [direction, artifacts] of [['inputs', request.artifacts], ['outputs', []]] as const) {
    artifacts.forEach((artifact: { projectId: string; id: string; path: string; revision: string; sha256: string }, index: number) => {
      projectIds.add(artifact.projectId);
      artifact.path = direction + '/' + index + '.txt';
      artifact.revision = 'fixture:1';
      const body = 'private-fixture-' + direction + '-' + artifact.id;
      artifact.sha256 = createHash('sha256').update(body).digest('hex');
      mkdirSync(join(root, artifact.projectId, direction), { recursive: true });
      writeFileSync(join(root, artifact.projectId, artifact.path), body);
      const paths = direction === 'inputs' ? inputPaths : outputPaths;
      (paths[artifact.projectId] ??= []).push(artifact.path);
    });
  }
  result.inputHash = requestHash(request);
  const input = validateRequest(request);
  const output = validateResult(input, result);
  const policy: ArtifactPolicy = {
    schema: 'agent-worker.artifact-policy', schemaVersion: 1, requestHash: requestHash(input),
    limits: { maxFileBytes: 1024 * 1024, maxTotalBytes: 4 * 1024 * 1024 },
    projects: [...projectIds].map(projectId => ({ projectId, root: join(root, projectId),
      inputs: (inputPaths[projectId] ??= []).map(path => ({ path, type: 'file' as const, revision: 'fixture:1' })),
      outputs: (outputPaths[projectId] ??= []).map(path => ({ path, type: 'file' as const, revision: 'fixture:1' })),
    })),
  };
  return { root, input, output, policy, state: createDeliveryState(input) };
}
const code = (expected: string) => (error: unknown) =>
  (error instanceof ArtifactError || error instanceof ContractError) && error.code === expected;
test('file verification is opt-in and capabilities retain the unimplemented host status', () => {
  assert.equal(capabilities.modelExecution, false);
  assert.equal(capabilities.artifactVerification.filesystemRead, true);
  assert.equal(capabilities.artifactVerification.filesystemWrite, false);
});
test('verified acceptance checks real inputs without applying caller state', t => {
  const f = fixture(t);
  assert.equal(verifyRequestArtifacts(f.input, f.policy).inputs.length, f.input.artifacts.length);
  const proposal = prepareVerifiedAcceptance(f.input, f.output, f.state, f.policy);
  assert.equal(proposal.verification.outputs.length, 0);
  assert.equal(f.state.status, 'pending');
  assert.equal(proposal.nextState.status, 'accepted');
});
test('changed input bytes block verified acceptance even when request and result still match', t => {
  const f = fixture(t);
  const artifact = f.input.artifacts[0];
  writeFileSync(join(f.policy.projects.find(project => project.projectId === artifact.projectId)!.root, artifact.path), 'changed');
  assert.doesNotThrow(() => validateResult(f.input, f.output));
  assert.throws(() => prepareVerifiedAcceptance(f.input, f.output, f.state, f.policy), code('artifact-hash-mismatch'));
});
test('stale or duplicate delivery is rejected before attempting file access', t => {
  const f = fixture(t);
  const proposal = prepareVerifiedAcceptance(f.input, f.output, f.state, f.policy);
  f.policy.projects[0].root = join(f.root, 'missing');
  assert.throws(() => prepareVerifiedAcceptance(f.input, f.output, proposal.nextState, f.policy), code('duplicate-result'));
  const cancelled = { ...f.state, status: 'cancelled' };
  assert.throws(() => prepareVerifiedAcceptance(f.input, f.output, cancelled, f.policy), code('inactive-dispatch'));
});
test('a policy from another request cannot authorize reads', t => {
  const f = fixture(t);
  assert.throws(() => verifyResultArtifacts(f.input, f.output, { ...f.policy, requestHash: 'f'.repeat(64) }), code('artifact-policy-mismatch'));
});
test('CLI verifies actual files, reports hash failure and does not leak file content or roots', t => {
  const f = fixture(t);
  const paths = ['request.json', 'result.json', 'state.json', 'policy.json'].map(name => join(f.root, name));
  [f.input, f.output, f.state, f.policy].forEach((data, index) => writeFileSync(paths[index], JSON.stringify(data)));
  const before = paths.map(path => readFileSync(path, 'utf8'));
  const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
  const run = (command: string, inputs: string[]) => {
    const result = spawnSync(process.execPath, [cli, command, ...inputs], { encoding: 'utf8', windowsHide: true });
    assert.equal(result.error, undefined);
    assert.equal(result.stderr, '');
    assert.equal(result.stdout.includes('private-fixture-'), false);
    assert.equal(result.stdout.includes(f.root), false);
    return { exit: result.status, data: JSON.parse(result.stdout) };
  };
  assert.equal(run('verify-request', [paths[0], paths[3]]).exit, 0);
  assert.equal(run('verify-result', [paths[0], paths[1], paths[3]]).exit, 0);
  const passed = run('prepare-verified-acceptance', paths);
  assert.equal(passed.exit, 0);
  assert.equal(passed.data.validation, 'delivery-and-artifact-content');
  assert.deepEqual(paths.map(path => readFileSync(path, 'utf8')), before);
  const artifact = f.input.artifacts[0];
  writeFileSync(join(f.policy.projects.find(project => project.projectId === artifact.projectId)!.root, artifact.path), 'changed');
  const failed = run('prepare-verified-acceptance', paths);
  assert.equal(failed.exit, 1);
  assert.equal(failed.data.code, 'artifact-hash-mismatch');
  assert.equal(run('verify-request', [paths[0]]).exit, 2);
});


test('checked-in real-file example is reproducible after build', () => {
  const script = fileURLToPath(new URL('../../examples/artifacts/verify.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script], { encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const data = JSON.parse(result.stdout);
  assert.equal(data.validation, 'delivery-and-artifact-content');
  assert.equal(data.verification.inputs.length, 1);
});
