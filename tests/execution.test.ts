import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { ArtifactError } from '@code-agent/worker-contracts/artifacts';
import { ContractError, contentHash } from '@code-agent/worker-contracts';
import { RuntimeError } from '@code-agent/worker-runtime';
import { requestHash, capabilities } from '../src/contracts.js';
import { execute, verifyAssessment } from '../src/execution.js';
import { ReviewError } from '../src/review-schema.js';
import { fixture } from './review-fixture.js';

const code = (expected: string) => (error: unknown) =>
  (error instanceof RuntimeError || error instanceof ArtifactError || error instanceof ContractError || error instanceof ReviewError) && error.code === expected;
for (const kind of ['codex', 'claude'] as const) {
  test(kind + ': exact captured lines produce an evidence assessment and bound pending result', async t => {
    const f = fixture(t);
    const before = structuredClone(f.request);
    const result = await execute(f.request, f.policy, f.config(f.assessment, kind));
    assert.equal(result.schemaVersion, 2);
    assert.equal(result.modelCalled, true);
    assert.equal(result.origin, 'model');
    assert.equal(result.acceptance, 'pending');
    assert.equal(result.result.status, 'no-findings');
    assert.equal(result.result.schemaVersion, 2);
    assert.ok('binding' in result.result);
    assert.deepEqual(result.result.binding, f.request.binding);
    assert.equal(result.result.inputHash, requestHash(f.request));
    assert.ok('resultId' in result.result);
    assert.equal(result.result.resultId, result.execution!.runId);
    assert.deepEqual(result.assessment, f.assessment);
    assert.equal(result.assessmentHash, contentHash(f.assessment));
    assert.deepEqual(f.request, before);
    assert.equal(verifyAssessment(f.request, result.assessment, f.policy).payload.status, result.result.status);
  });
}
test('plan review returns grounded changes-requested and stable subject binding', async t => {
  const f = fixture(t, 'plan'); f.issue();
  const result = await execute(f.request, f.policy, f.config());
  assert.equal(result.result.kind, 'plan');
  assert.equal(result.result.status, 'changes-requested');
  assert.equal(result.result.subjectHash, f.request.subjectHash);
});
test('incomplete sources return input-check needs-context without even starting preflight', async t => {
  const f = fixture(t); f.request.artifacts = f.request.artifacts.filter(artifact => artifact.id !== 'code'); f.sync();
  const result = await execute(f.request, f.policy, f.config());
  assert.equal(result.modelCalled, false);
  assert.equal(result.execution, null);
  assert.equal(result.origin, 'input-check');
  assert.equal(result.result.status, 'needs-context');
  assert.deepEqual(result.result.checkedCriteria, []);
  assert.equal(fs.existsSync(f.audit), false);
  assert.equal(verifyAssessment(f.request, result.assessment, f.policy).payload.status, 'needs-context');
});
test('failed and skipped reports preserve a blocking finding without a model call', async t => {
  const f = fixture(t); f.record.checks[0].status = 'FAIL'; f.record.checks[1].status = 'SKIP'; f.saveRecord();
  const result = await execute(f.request, f.policy, f.config());
  assert.equal(result.modelCalled, false);
  assert.equal(result.result.status, 'needs-context');
  assert.equal(result.result.findings[0].severity, 'blocking');
  assert.equal(fs.existsSync(f.audit), false);
});
test('model contradictions and fabricated citations are rejected rather than accepted as output', async t => {
  const f = fixture(t);
  await assert.rejects(execute(f.request, f.policy, f.config({ ...f.assessment, status: 'no-findings' })), code('review-assessment-invalid'));
  f.assessment.criteria[0].evidence = [{ type: 'lines', artifactId: 'code', startLine: 1, endLine: 1, quote: 'invented' }];
  await assert.rejects(execute(f.request, f.policy, f.config()), code('review-evidence-mismatch'));
});
test('bad policy, changed bytes and changed citations fail independently', async t => {
  const f = fixture(t);
  await assert.rejects(execute(f.request, { ...f.policy, requestHash: 'f'.repeat(64) }, f.config()), code('artifact-policy-mismatch'));
  const proof = verifyAssessment(f.request, f.assessment, f.policy);
  assert.equal(proof.payload.status, 'no-findings');
  fs.writeFileSync(join(f.root, f.request.artifacts[0].path), 'changed');
  await assert.rejects(execute(f.request, f.policy, f.config()), code('artifact-hash-mismatch'));
  assert.throws(() => verifyAssessment(f.request, f.assessment, f.policy), code('artifact-hash-mismatch'));
  assert.equal(fs.existsSync(f.audit), false);
});
test('binary, invalid UTF-8, v1 and cancellation are rejected before review', async t => {
  for (const bytes of [Buffer.from([0xff]), Buffer.from([65, 0, 66])]) {
    const f = fixture(t), artifact = f.request.artifacts[0];
    fs.writeFileSync(join(f.root, artifact.path), bytes); artifact.sha256 = createHash('sha256').update(bytes).digest('hex'); f.policy.requestHash = requestHash(f.request);
    await assert.rejects(execute(f.request, f.policy, f.config()), code('input-encoding-invalid'));
    assert.equal(fs.existsSync(f.audit), false);
  }
  const f = fixture(t);
  const v1 = JSON.parse(fs.readFileSync(new URL('../../examples/request.json', import.meta.url), 'utf8'));
  await assert.rejects(execute(v1, f.policy, f.config()), code('unsupported-handoff-version'));
  await assert.rejects(execute(f.request, f.policy, f.config(), AbortSignal.abort()), code('host-cancelled'));
});
test('CLI distinguishes reviewed output, readiness, evidence verification and failures', t => {
  const f = fixture(t);
  const paths = ['request.json', 'policy.json', 'host.json', 'assessment.json'].map(name => join(f.root, name));
  const config = f.config(f.assessment, 'claude');
  const save = () => [f.request, f.policy, config, f.assessment].forEach((value, index) => fs.writeFileSync(paths[index], JSON.stringify(value)));
  save();
  const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
  const run = (args: string[]) => {
    const result = spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8', windowsHide: true, timeout: 10000 });
    assert.equal(result.stderr, '');
    return { exit: result.status, body: JSON.parse(result.stdout) };
  };
  const output = run(['execute', ...paths.slice(0, 3)]);
  assert.equal(output.exit, 0); assert.equal(output.body.status, 'executed');
  assert.equal(output.body.validation, 'review-evidence'); assert.equal(output.body.modelCalled, true);
  const checked = run(['verify-assessment', paths[0], paths[3], paths[1]]);
  assert.equal(checked.exit, 0); assert.equal(checked.body.payload.status, 'no-findings');
  f.assessment.criteria[0].evidence[0] = { type: 'lines', artifactId: 'requirements', startLine: 1, endLine: 1, quote: 'private-invented-text' };
  save();
  const failed = run(['verify-assessment', paths[0], paths[3], paths[1]]);
  assert.equal(failed.exit, 1); assert.equal(failed.body.code, 'review-evidence-mismatch');
  assert.equal(JSON.stringify(failed.body).includes('private-invented-text'), false);
  assert.equal(JSON.stringify(failed.body).includes(f.root), false);
  f.request.artifacts = f.request.artifacts.filter(artifact => artifact.kind !== 'verification'); f.sync(); save();
  const readiness = run(['execute', ...paths.slice(0, 3)]);
  assert.equal(readiness.exit, 0); assert.equal(readiness.body.validation, 'review-readiness');
  assert.equal(readiness.body.modelCalled, false);
  assert.equal(run(['verify-assessment', paths[0]]).exit, 2);
});
test('capabilities keep legacy contracts separate from evidence review and live quality', () => {
  assert.deepEqual(capabilities.requestVersions, [1, 2]);
  assert.deepEqual(capabilities.review.executionVersions, [2]);
  assert.equal(capabilities.review.liveQualityValidated, false);
  assert.equal(capabilities.integrations.codeAgent, false);
});

test('checked-in plan and implementation evidence examples are reproducible without models', () => {
  const script = fileURLToPath(new URL('../../examples/review/verify.mjs', import.meta.url));
  for (const [kind, expected] of [['plan', 'no-findings'], ['implementation', 'changes-requested']]) {
    const result = spawnSync(process.execPath, [script, kind], { encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const data = JSON.parse(result.stdout);
    assert.equal(data.validation, 'review-evidence');
    assert.equal(data.payload.status, expected);
    assert.equal(data.verification.outputs.length, 0);
  }
});

test('manual live example remains opt-in after evidence review changes', () => {
  const script = fileURLToPath(new URL('../../examples/execution/run.mjs', import.meta.url));
  const result = spawnSync(process.execPath, [script], { encoding: 'utf8', windowsHide: true,
    env: { ...process.env, CODE_AGENT_LIVE_EVAL: '' } });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(JSON.parse(result.stdout).status, 'NOT_RUN');
});
