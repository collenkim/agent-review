import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { bindingFromPlanning, bindingFromReview, contentHash, subjectHash, ContractError } from '@code-agent/worker-contracts';
import {
  ReviewRequestV2Schema, type ReviewRequestV2, type ReviewResultV2,
  validateRequest, validateResult, requestHash, createDeliveryState, prepareAcceptance, assertCurrentDelivery,
} from '../src/contracts.js';
import * as v1 from '../src/contracts-v1.js';

const legacy = () => JSON.parse(readFileSync(new URL('../../examples/request.json', import.meta.url), 'utf8'));
function request(): ReviewRequestV2 {
  const binding = bindingFromReview({
    work: { id: 'W1', target: 'doc/work/W1', cycle: { number: 1 }, request: { revision: 1 } },
    round: { round: 1, at: '2026-11-29T01:00:00Z', treeHash: 'sha256:' + 'a'.repeat(16), planHash: 'sha256:' + 'b'.repeat(16),
      manifestHash: 'sha256:' + 'c'.repeat(16), baseCommit: 'd'.repeat(40) },
    run: { sessionId: 'S1', agentId: 'A1', startedAt: '2026-11-29T01:01:00Z' },
    attemptNumber: 1, upstream: { missionId: 'M1', taskId: 'MT1', attemptId: 'MA1', planVersion: 1 },
  });
  return ReviewRequestV2Schema.parse({ ...legacy(), schemaVersion: 2, binding, kind: 'implementation', subjectHash: subjectHash(binding.subject) });
}
function result(input = request()): ReviewResultV2 {
  return {
    schema: 'agent-review.result', schemaVersion: 2, resultId: 'result:1',
    projectId: input.projectId, requestId: input.requestId, inputHash: requestHash(input), binding: structuredClone(input.binding),
    kind: input.kind, subjectHash: input.subjectHash, status: 'no-findings',
    checkedCriteria: input.criteria.map(item => item.id), findings: [], questions: [],
  };
}
const code = (expected: string) => (error: unknown) => error instanceof ContractError && error.code === expected;

test('v2 validates bound results and prepares a receipt without changing caller state', () => {
  const input = request(); const output = result(input); const state = createDeliveryState(input, 7);
  assert.deepEqual(validateResult(input, output), output);
  const proposal = prepareAcceptance(input, output, state);
  assert.equal(state.status, 'pending');
  assert.equal(proposal.nextState.revision, 8);
  assert.equal(proposal.nextState.receipt?.resultHash, contentHash(output));
});
test('result binding and project cannot be substituted', () => {
  for (const [key, value] of Object.entries({ workId: 'W2', target: 'other', cycle: 2, requirementRevision: 2,
    taskId: 'other', dispatchId: 'D2', attempt: 2 })) {
    const output = result(); Object.assign(output.binding, { [key]: value });
    assert.throws(() => validateResult(request(), output), code('binding-mismatch'));
  }
  const other = result(); other.projectId = 'other';
  assert.throws(() => validateResult(request(), other), code('binding-mismatch'));
  const upstream = result(); upstream.binding.upstream!.planVersion++;
  assert.throws(() => validateResult(request(), upstream), code('binding-mismatch'));
});
test('full request hash includes referenced artifacts and request content', () => {
  const changed = request(); changed.artifacts[0].sha256 = 'e'.repeat(64);
  assert.throws(() => validateResult(changed, result()), code('input-mismatch'));
  const changedContent = request();
  changedContent.criteria[0].description += ' extra';
  assert.throws(() => validateResult(changedContent, result()), code('input-mismatch'));
  assert.equal(requestHash(request()), requestHash(Object.fromEntries(Object.entries(request()).reverse())));
});
test('an internally matching old request/result pair fails against a newer active dispatch', () => {
  const input = request(); const output = result(input);
  const current = request(); current.binding.attempt++; current.binding.dispatchId = 'D2';
  assert.doesNotThrow(() => validateResult(input, output));
  assert.throws(() => prepareAcceptance(input, output, createDeliveryState(current, 1)), code('stale-request'));
  const revised = request(); revised.binding.requirementRevision++;
  assert.throws(() => prepareAcceptance(input, output, createDeliveryState(revised, 2)), code('stale-request'));
});
test('persisted duplicate, conflicting result, and cancelled dispatch are rejected', () => {
  const input = request(); const output = result(input); const state = createDeliveryState(input);
  const saved = JSON.parse(JSON.stringify(prepareAcceptance(input, output, state).nextState));
  assert.throws(() => prepareAcceptance(input, output, saved), code('duplicate-result'));
  assert.throws(() => prepareAcceptance(input, { ...output, resultId: 'result:2' }, saved), code('conflicting-result'));
  for (const status of ['cancelled', 'superseded']) {
    assert.throws(() => prepareAcceptance(input, output, { ...state, status }), code('inactive-dispatch'));
  }
});
test('two concurrent proposals require caller CAS before persistence', () => {
  const input = request(); const output = result(input); const state = createDeliveryState(input);
  const first = prepareAcceptance(input, output, state);
  const second = prepareAcceptance(input, output, state);
  assert.throws(() => assertCurrentDelivery(first.nextState, second.expectedRevision, second.expectedStateHash), code('concurrent-update'));
});
test('receiving needs-context is not completion or approval', () => {
  const output = result(); output.status = 'needs-context';
  output.questions = [{ id: 'Q1', question: '추가 근거가 필요합니다.', reason: '입력 부족' }];
  output.checkedCriteria = [];
  assert.equal(validateResult(request(), output).status, 'needs-context');
  assert.equal(prepareAcceptance(request(), output, createDeliveryState(request())).nextState.status, 'accepted');
  assert.throws(() => validateResult(request(), { ...output, approved: true }));
});
test('v1 validation and hash remain supported, but v1 has no delivery acceptance', () => {
  assert.deepEqual(validateRequest(legacy()), v1.validateRequest(legacy()));
  assert.equal(requestHash(legacy()), v1.requestHash(legacy()));
  assert.throws(() => createDeliveryState(legacy()), code('unsupported-handoff-version'));
  assert.throws(() => prepareAcceptance(legacy(), {}, {}), code('unsupported-handoff-version'));
});
test('missing binding, wrong subject role, and mixed schema versions are rejected', () => {
  const { binding: _binding, ...missing } = request();
  assert.throws(() => validateRequest(missing));
  const wrong = request();
  wrong.kind = 'plan';
  assert.throws(() => validateRequest(wrong), code('binding-mismatch'));
  const { binding: _b, projectId: _p, resultId: _r, ...old } = result();
  assert.throws(() => validateResult(request(), { ...old, schemaVersion: 1 }), code('unsupported-handoff-version'));
  assert.throws(() => validateRequest({ ...request(), schemaVersion: 99 }));
});
test('CLI checks persisted receipt on a second process and never writes input files', () => {
  const folder = mkdtempSync(join(tmpdir(), 'agent-review-delivery-'));
  try {
    const input = request(); const output = result(input); const state = createDeliveryState(input);
    const paths = ['request.json', 'result.json', 'delivery.json'].map(name => join(folder, name));
    [input, output, state].forEach((value, i) => writeFileSync(paths[i], JSON.stringify(value)));
    const before = paths.map(path => readFileSync(path, 'utf8'));
    const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
    const run = () => spawnSync(process.execPath, [cli, 'prepare-acceptance', ...paths], { encoding: 'utf8', windowsHide: true });
    const first = run();
    assert.equal(first.status, 0, first.stdout + first.stderr);
    const proposal = JSON.parse(first.stdout);
    assert.equal(proposal.status, 'eligible');
    assert.equal(proposal.validation, 'delivery-contract-only');
    assert.deepEqual(paths.map(path => readFileSync(path, 'utf8')), before);
    writeFileSync(paths[2], JSON.stringify(proposal.nextState));
    const duplicate = run();
    assert.equal(duplicate.status, 1);
    assert.equal(JSON.parse(duplicate.stdout).code, 'duplicate-result');
    const current = request(); current.binding.attempt++; current.binding.dispatchId = 'next';
    writeFileSync(paths[2], JSON.stringify(createDeliveryState(current, 2)));
    const stale = run();
    assert.equal(stale.status, 1);
    assert.equal(JSON.parse(stale.stdout).code, 'stale-request');
  } finally { rmSync(folder, { recursive: true, force: true }); }
});

test('plan review binds critic dispatch and the exact planned subject', () => {
  const input = request();
  input.binding = bindingFromPlanning({ work: { id: 'W1', target: 'doc/work/W1', request: { revision: 1 } },
    task: { id: 'critic:1', role: 'critic' }, attempt: { dispatchId: 'critic-D1', inputHash: 'sha256:' + 'a'.repeat(16) },
    attemptNumber: 1, planHash: 'sha256:' + 'b'.repeat(16), upstream: null });
  input.kind = 'plan'; input.subjectHash = subjectHash(input.binding.subject);
  const output = result(input); const original = structuredClone(input);
  assert.equal(prepareAcceptance(input, output, createDeliveryState(input)).nextState.status, 'accepted');
  assert.throws(() => validateRequest({ ...input, subjectHash: 'f'.repeat(64) }), code('binding-mismatch'));
  assert.throws(() => validateResult(input, { ...output, subjectHash: 'f'.repeat(64) }), code('binding-mismatch'));
  input.binding.subject.planHash = 'sha256:' + 'e'.repeat(16);
  input.subjectHash = subjectHash(input.binding.subject);
  assert.throws(() => prepareAcceptance(original, output, createDeliveryState(input)), code('stale-request'));
});

test('published v2 example stays valid through result and delivery checks', () => {
  const example = (name: string): unknown => JSON.parse(readFileSync(new URL('../../examples/v2/' + name + '.json', import.meta.url), 'utf8'));
  assert.equal(prepareAcceptance(example('request'), example('result'), example('delivery-state')).nextState.status, 'accepted');
});
