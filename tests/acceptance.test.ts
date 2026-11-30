import test from 'node:test';
import assert from 'node:assert/strict';
import { contentHash } from '@code-agent/worker-contracts';
import { execute } from '../src/execution.js';
import { createDeliveryState } from '../src/contracts.js';
import { prepareExecutionAcceptance } from '../src/acceptance.js';
import { fixture } from './review-fixture.js';

test('실행 봉투 전체를 영수증에 묶고 중복·충돌·취소·교체를 거부한다', async t => {
  const f = fixture(t);
  const envelope = await execute(f.request, f.policy, f.config());
  const state = createDeliveryState(f.request);
  const proposal = prepareExecutionAcceptance(f.request, envelope, state, f.policy);
  assert.equal(proposal.nextState.receipt?.resultHash, contentHash(envelope));
  assert.equal(state.status, 'pending');
  assert.throws(() => prepareExecutionAcceptance(f.request, envelope, proposal.nextState, f.policy), /이미 수신/);
  for (const status of ['cancelled', 'superseded']) assert.throws(() => prepareExecutionAcceptance(f.request, envelope, { ...state, status }, f.policy));
  const conflict = structuredClone(envelope);
  conflict.execution!.promptHash = 'a'.repeat(64);
  assert.throws(() => prepareExecutionAcceptance(f.request, conflict, proposal.nextState, f.policy), /이미 수신한 결과와/);
});
test('평가·파생 결과·실행 기록·검증 요약 중 하나만 바뀐 봉투를 거부한다', async t => {
  const f = fixture(t);
  const envelope = await execute(f.request, f.policy, f.config());
  const state = createDeliveryState(f.request);
  const mutations = [
    (value: any) => { value.assessmentHash = '0'.repeat(64); },
    (value: any) => { value.execution.promptHash = '0'.repeat(64); },
    (value: any) => { value.execution.outputHash = '0'.repeat(64); },
    (value: any) => { value.execution.runId = 'other'; },
    (value: any) => { value.execution.turnId = null; },
    (value: any) => { value.modelCalled = false; },
    (value: any) => { value.verification = {}; },
    (value: any) => { value.result.checkedCriteria = []; },
    (value: any) => { value.assessment.criteria[0].explanation = '다른 평가'; value.assessmentHash = contentHash(value.assessment); },
    (value: any) => { value.origin = 'input-check'; value.execution = null; value.modelCalled = false; },
  ];
  for (const mutate of mutations) { const copy = structuredClone(envelope); mutate(copy); assert.throws(() => prepareExecutionAcceptance(f.request, copy, state, f.policy)); }
});
test('모델 없는 근거 부족도 수신은 가능하지만 no-findings로 바꿀 수 없다', async t => {
  const f = fixture(t);
  f.record.checks[0].status = 'NOT_RUN'; f.saveRecord();
  const envelope = await execute(f.request, f.policy, f.config());
  assert.equal(envelope.modelCalled, false);
  const proposal = prepareExecutionAcceptance(f.request, envelope, createDeliveryState(f.request), f.policy);
  assert.equal(proposal.result.status, 'needs-context');
  const copy = structuredClone(envelope);
  copy.result.status = 'no-findings'; copy.result.questions = [];
  assert.throws(() => prepareExecutionAcceptance(f.request, copy, createDeliveryState(f.request), f.policy));
});
test('수신 전 원본 파일 변경을 거부한다', async t => {
  const f = fixture(t);
  const envelope = await execute(f.request, f.policy, f.config());
  f.bodies.code += '// changed'; f.sync();
  assert.throws(() => prepareExecutionAcceptance(f.request, envelope, createDeliveryState(f.request), f.policy));
});
