import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { requestHash, validateRequest, validateResult, type ReviewResult } from '../src/contracts.js';

const input = () => validateRequest(JSON.parse(readFileSync(new URL('../../examples/request.json', import.meta.url), 'utf8')));
function result(): ReviewResult {
  const request = input();
  return { schema: 'agent-review.result', schemaVersion: 1, requestId: request.requestId,
    inputHash: requestHash(request), kind: request.kind, subjectHash: request.subjectHash,
    status: 'no-findings', checkedCriteria: request.criteria.map(item => item.id), findings: [], questions: [] };
}
test('현재 대상과 모든 기준에 연결된 결과를 받는다', () => {
  assert.equal(validateResult(input(), result()).status, 'no-findings');
});
test('대상이나 입력 근거가 바뀌면 이전 결과를 거절한다', () => {
  const changedTarget = input(); changedTarget.subjectHash = 'c'.repeat(64);
  assert.throws(() => validateResult(changedTarget, result()));
  const changedSource = input(); changedSource.artifacts[0].sha256 = 'd'.repeat(64);
  assert.throws(() => validateResult(changedSource, result()));
});
test('미검토 기준을 no-findings로 통과시키지 않는다', () => {
  const partial = result(); partial.checkedCriteria.pop();
  assert.throws(() => validateResult(input(), partial));
  partial.status = 'needs-context';
  partial.questions = [{ id: 'Q1', question: '호출자 코드를 제공해야 한다.', reason: '보존 조건 근거 부족' }];
  assert.equal(validateResult(input(), partial).status, 'needs-context');
});
test('지적은 실제 입력의 기준과 근거에 연결돼야 한다', () => {
  const found = result(); found.status = 'changes-requested';
  found.findings = [{ id: 'F1', severity: 'blocking', criterionIds: ['AC-2'], artifactIds: ['diff-1'], description: '취소 거부 시 상태 변경을 확인해야 한다.' }];
  assert.equal(validateResult(input(), found).findings.length, 1);
  found.findings[0].artifactIds = ['invented-evidence'];
  assert.throws(() => validateResult(input(), found));
});
test('중복 기준과 모순된 결과를 거절한다', () => {
  const request = input(); request.criteria.push(request.criteria[0]);
  assert.throws(() => validateRequest(request));
  const inconsistent = result(); inconsistent.status = 'changes-requested';
  assert.throws(() => validateResult(input(), inconsistent));
  assert.throws(() => validateRequest({ ...input(), schemaVersion: 2 }));
});
