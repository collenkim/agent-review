import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ArtifactError, type ArtifactPolicy } from '@code-agent/worker-contracts/artifacts';
import { ContractError, subjectHash } from '@code-agent/worker-contracts';
import { RuntimeError, type HostConfig } from '@code-agent/worker-runtime';
import { requestHash } from '../src/contracts.js';
import { execute } from '../src/execution.js';

const fake = new URL('../../../code-agent/packages/worker-runtime/tests/fixtures/host.mjs', import.meta.url).href;
const code = (expected: string) => (error: unknown) =>
  (error instanceof RuntimeError || error instanceof ArtifactError || error instanceof ContractError) && error.code === expected;
function fixture(t: TestContext, output: unknown, kind: HostConfig['kind'] = 'codex', bytes = Buffer.from('검증된 문서\r\n한글\n')) {
  const root = fs.mkdtempSync(join(tmpdir(), 'worker-execution-test-'));
  t.after(() => {
    const delta = relative(tmpdir(), root);
    assert.ok(delta && !isAbsolute(delta) && delta !== '..' && !delta.startsWith('..' + sep));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const request = JSON.parse(fs.readFileSync(new URL('../../examples/v2/request.json', import.meta.url), 'utf8'));
  request.artifacts.forEach((artifact: any, index: number) => {
    artifact.path = 'input-' + index + '.md';
    artifact.revision = 'test:1';
    artifact.sha256 = createHash('sha256').update(bytes).digest('hex');
    fs.writeFileSync(join(root, artifact.path), bytes);
  });
  const policy: ArtifactPolicy = {
    schema: 'agent-worker.artifact-policy', schemaVersion: 1, requestHash: requestHash(request),
    limits: { maxFileBytes: 65536, maxTotalBytes: 262144 },
    projects: [{ projectId: request.projectId, root, inputs: request.artifacts.map((artifact: any) =>
      ({ path: artifact.path, type: 'file', revision: artifact.revision })), outputs: [] }],
  };
  const executable = join(root, 'host.mjs'), audit = join(root, 'audit.json');
  fs.writeFileSync(executable, 'import { run } from ' + JSON.stringify(fake) + ';\nrun(' +
    JSON.stringify({ kind, output, audit, expectedText: bytes.toString('utf8'), forbidden: root }) + ');\n');
  const config: HostConfig = { schema: 'agent-worker.host', schemaVersion: 1, kind, executable, model: 'test-model',
    timeoutMs: 5000, maxPromptBytes: 65536, maxOutputBytes: 65536 };
  return { request, policy, config, root, audit };
}

const ready = { status: 'no-findings', checkedCriteria: ['AC-1', 'AC-2'], findings: [], questions: [] };
for (const kind of ['codex', 'claude'] as const) {
  test(kind + ': result receives trusted request binding and remains pending acceptance', async t => {
    const f = fixture(t, ready, kind);
    const before = structuredClone(f.request);
    const result = await execute(f.request, f.policy, f.config);
    assert.equal(result.acceptance, 'pending');
    assert.equal(result.result.status, 'no-findings');
    assert.equal(result.result.schemaVersion, 2);
    assert.ok('binding' in result.result);
    assert.deepEqual(result.result.binding, f.request.binding);
    assert.equal(result.result.inputHash, requestHash(f.request));
    assert.ok('resultId' in result.result);
    assert.equal(result.result.resultId, result.execution.runId);
    assert.deepEqual(f.request, before);
  });
}
test('incomplete coverage, unknown references and forged bindings are rejected', async t => {
  for (const draft of [
    { ...ready, checkedCriteria: ['AC-1'] }, { ...ready, checkedCriteria: ['AC-1', 'AC-2', 'unknown'] },
    { ...ready, binding: {} }, { ...ready, status: 'needs-context' },
    { ...ready, status: 'changes-requested', findings: [{
      id: 'F-1', severity: 'blocking', criterionIds: ['AC-1'], artifactIds: ['missing'], description: '누락',
    }] },
  ]) {
    const f = fixture(t, draft);
    await assert.rejects(execute(f.request, f.policy, f.config), code('host-result-invalid'));
  }
});
test('missing context is a submitted question rather than an approval', async t => {
  const draft = { ...ready, status: 'needs-context', checkedCriteria: [], questions: [{ id: 'Q-1', question: '코드는?', reason: '누락' }] };
  const f = fixture(t, draft);
  const result = await execute(f.request, f.policy, f.config);
  assert.equal(result.result.status, 'needs-context');
  assert.equal(result.acceptance, 'pending');
});

test('bad policy and changed artifact bytes fail before any host execution', async t => {
  const f = fixture(t, ready);
  await assert.rejects(execute(f.request, { ...f.policy, requestHash: 'f'.repeat(64) }, f.config), code('artifact-policy-mismatch'));
  fs.writeFileSync(join(f.root, f.request.artifacts[0].path), 'changed');
  await assert.rejects(execute(f.request, f.policy, f.config), code('artifact-hash-mismatch'));
  assert.equal(fs.existsSync(f.audit), false);
});
test('binary and invalid UTF-8 documents cannot enter a model prompt', async t => {
  for (const bytes of [Buffer.from([0xff]), Buffer.from([65, 0, 66])]) {
    const f = fixture(t, ready, 'codex', bytes);
    await assert.rejects(execute(f.request, f.policy, f.config), code('input-encoding-invalid'));
    assert.equal(fs.existsSync(f.audit), false);
  }
});
test('v1 requests cannot open a host', async t => {
  const f = fixture(t, ready);
  const v1 = JSON.parse(fs.readFileSync(new URL('../../examples/request.json', import.meta.url), 'utf8'));
  await assert.rejects(execute(v1, f.policy, f.config), code('unsupported-handoff-version'));
  assert.equal(fs.existsSync(f.audit), false);
});
test('CLI executes with one JSON result and retains caller files', t => {
  const f = fixture(t, ready, 'claude');
  const paths = ['request.json', 'policy.json', 'host.json'].map(name => join(f.root, name));
  [f.request, f.policy, f.config].forEach((value, index) => fs.writeFileSync(paths[index], JSON.stringify(value)));
  const before = paths.map(path => fs.readFileSync(path, 'utf8'));
  const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
  const run = (args: string[]) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', windowsHide: true, timeout: 10000 });
  const probe = run(['preflight', paths[2]]);
  assert.equal(probe.status, 0, probe.stdout + probe.stderr);
  assert.equal(JSON.parse(probe.stdout).modelCalled, false);
  assert.equal(fs.existsSync(f.audit), false);
  const result = run(['execute', ...paths]);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(result.stderr, '');
  const data = JSON.parse(result.stdout);
  assert.equal(data.status, 'executed');
  assert.equal(data.validation, 'host-and-draft');
  assert.deepEqual(paths.map(path => fs.readFileSync(path, 'utf8')), before);
  fs.writeFileSync(join(f.root, f.request.artifacts[0].path), 'private-content');
  const failed = run(['execute', ...paths]);
  assert.equal(failed.status, 1);
  assert.equal(JSON.parse(failed.stdout).code, 'artifact-hash-mismatch');
  assert.equal(failed.stdout.includes('private-content'), false);
  assert.equal(failed.stdout.includes(f.root), false);
});

test('plan review and referenced findings retain trusted subject identity', async t => {
  const f = fixture(t, { ...ready, status: 'changes-requested', findings: [{ id: 'F-1', severity: 'blocking',
    criterionIds: ['AC-1'], artifactIds: ['req-1'], description: '합성 지적' }] });
  f.request.kind = 'plan';
  f.request.binding.subject = { kind: 'plan-review', sourceInputHash: 'sha256:' + 'a'.repeat(16), planHash: 'sha256:' + 'b'.repeat(16) };
  f.request.subjectHash = subjectHash(f.request.binding.subject);
  f.policy.requestHash = requestHash(f.request);
  const result = await execute(f.request, f.policy, f.config);
  assert.equal(result.result.kind, 'plan');
  assert.equal(result.result.status, 'changes-requested');
  assert.equal(result.result.subjectHash, f.request.subjectHash);
});
