import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateAssessment, readinessAssessment } from '../src/review-policy.js';
import { ReviewError, AssessmentSchema } from '../src/review-schema.js';
import { fixture } from './review-fixture.js';
import { dispatchSize, reviewJob } from '../src/execution.js';

test('dispatch size includes the instructions, structured documents and output schema', t => {
  const f = fixture(t);
  const context = f.context();
  const job = reviewJob(context.request, context, context.documents);
  const expected = [job.instructions, JSON.stringify(job.input), JSON.stringify(job.outputSchema)]
    .reduce((sum, value) => sum + Buffer.byteLength(value), 0);
  assert.equal(dispatchSize(f.request, f.policy).promptBytes, expected);
  f.record.checks[0].status = 'NOT_RUN';
  f.saveRecord();
  assert.equal(dispatchSize(f.request, f.policy).promptBytes, null);
});

const error = (expected: string) => (value: unknown) => value instanceof ReviewError && value.code === expected;
for (const kind of ['plan', 'implementation'] as const) {
  test(kind + ': complete grounded criteria produce no-findings', t => {
    const f = fixture(t, kind);
    const result = evaluateAssessment(f.context(), f.assessment);
    assert.equal(result.payload.status, 'no-findings');
    assert.deepEqual(result.payload.checkedCriteria, ['AC-1', 'AC-2']);
    assert.match(result.assessmentHash, /^[a-f0-9]{64}$/);
  });
  test(kind + ': blocking and advisory findings retain impact, remedy and artifact references', t => {
    for (const severity of ['blocking', 'advisory'] as const) {
      const f = fixture(t, kind); f.issue('AC-1', severity);
      const result = evaluateAssessment(f.context(), f.assessment);
      assert.equal(result.payload.status, 'changes-requested');
      assert.equal(result.payload.findings[0].severity, severity);
      assert.match(result.payload.findings[0].description, /영향:.*\n수정 방향:/);
      assert.deepEqual(result.payload.findings[0].artifactIds, [kind === 'plan' ? 'plan' : 'code']);
    }
  });
}
test('partial context preserves confirmed findings and excludes unknown criteria from checked', t => {
  const f = fixture(t); f.issue();
  f.assessment.criteria[1].outcome = 'needs-context'; f.assessment.criteria[1].evidence = [];
  f.assessment.questions.push({ id: 'Q-1', criterionIds: ['AC-2'], question: '거부 경로의 호출자 코드는?', reason: '호출 경로가 제공되지 않았습니다.' });
  const result = evaluateAssessment(f.context(), f.assessment);
  assert.equal(result.payload.status, 'needs-context');
  assert.deepEqual(result.payload.checkedCriteria, ['AC-1']);
  assert.equal(result.payload.findings.length, 1);
});
test('missing, duplicate and unknown criteria cannot be called fully reviewed', t => {
  const f = fixture(t);
  for (const criteria of [f.assessment.criteria.slice(1), [f.assessment.criteria[0], f.assessment.criteria[0]],
    [{ ...f.assessment.criteria[0], criterionId: 'missing' }, f.assessment.criteria[1]]]) {
    assert.throws(() => evaluateAssessment(f.context(), { ...f.assessment, criteria }), error('review-reference-invalid'));
  }
});
test('forged whole verdicts and unknown model fields are rejected', t => {
  const f = fixture(t);
  assert.throws(() => evaluateAssessment(f.context(), { ...f.assessment, status: 'no-findings' }), error('review-assessment-invalid'));
  assert.throws(() => evaluateAssessment(f.context(), { ...f.assessment, schemaVersion: 2 }), error('review-assessment-invalid'));
  assert.equal(AssessmentSchema.safeParse({ ...f.assessment, binding: {} }).success, false);
});
test('citations require exact full lines, correct bounds, BOM and whitespace', t => {
  const f = fixture(t, 'plan');
  for (const citation of [
    { ...f.cite('requirements'), quote: '본인 주문만 취소한다.' },
    { ...f.cite('plan'), quote: '소유자와 상태를 검사한 후' },
    { ...f.cite('plan'), startLine: 2, endLine: 1 },
    { ...f.cite('plan'), endLine: 100 },
    { ...f.cite('plan'), quote: ' ' + f.bodies.plan.split('\n')[0] },
  ]) {
    const assessment = structuredClone(f.assessment); assessment.criteria[0].evidence[0] = citation;
    assert.throws(() => evaluateAssessment(f.context(), assessment), error('review-evidence-mismatch'));
  }
  f.assessment.criteria[0].evidence[0] = f.cite('requirements', 1, 2);
  assert.doesNotThrow(() => evaluateAssessment(f.context(), f.assessment));
});
test('unknown artifacts, check IDs and duplicated citations are rejected', t => {
  const f = fixture(t);
  for (const [citation, expected] of [
    [{ ...f.cite('code'), artifactId: 'outside' }, 'review-reference-invalid'],
    [{ type: 'verification', artifactId: 'verification', checkId: 'unknown' }, 'review-evidence-mismatch'],
    [{ type: 'verification', artifactId: 'verification', checkId: 'TC-2' }, 'review-reference-invalid'],
  ] as const) {
    const assessment = structuredClone(f.assessment); assessment.criteria[0].evidence[0] = citation;
    assert.throws(() => evaluateAssessment(f.context(), assessment), error(expected));
  }
  f.assessment.criteria[0].evidence.push(f.assessment.criteria[0].evidence[0]);
  assert.throws(() => evaluateAssessment(f.context(), f.assessment), error('review-reference-invalid'));
});
test('no-issue needs role-specific sources and a criterion-specific PASS check', t => {
  for (const kind of ['plan', 'implementation'] as const) {
    const f = fixture(t, kind);
    f.assessment.criteria[0].evidence = [f.cite('requirements')];
    assert.throws(() => evaluateAssessment(f.context(), f.assessment), error('review-verdict-conflict'));
  }
  const f = fixture(t);
  f.assessment.criteria[0].evidence[3] = f.cite('verification');
  assert.throws(() => evaluateAssessment(f.context(), f.assessment), error('review-verdict-conflict'));
});
test('questions, findings and outcomes must agree in both directions', t => {
  for (const scenario of ['issue-no-finding', 'unknown-no-question', 'finding-on-clear', 'question-on-clear']) {
    const f = fixture(t);
    if (scenario === 'issue-no-finding') f.assessment.criteria[0].outcome = 'issue';
    if (scenario === 'unknown-no-question') f.assessment.criteria[0].outcome = 'needs-context';
    if (scenario === 'finding-on-clear') { f.issue(); f.assessment.criteria[0].outcome = 'no-issue'; }
    if (scenario === 'question-on-clear') f.assessment.questions.push({ id: 'Q', criterionIds: ['AC-1'], question: '추가 자료?', reason: '없음' });
    assert.throws(() => evaluateAssessment(f.context(), f.assessment), error('review-verdict-conflict'));
  }
});
test('findings need subject evidence, unique criterion links and existing IDs', t => {
  for (const scenario of ['unknown', 'duplicate', 'requirement-only']) {
    const f = fixture(t); f.issue();
    if (scenario === 'unknown') f.assessment.findings[0].criterionIds = ['unknown'];
    if (scenario === 'duplicate') f.assessment.findings[0].criterionIds = ['AC-1', 'AC-1'];
    if (scenario === 'requirement-only') f.assessment.findings[0].evidence = [f.cite('requirements')];
    assert.throws(() => evaluateAssessment(f.context(), f.assessment), error(scenario === 'requirement-only' ? 'review-verdict-conflict' : 'review-reference-invalid'));
  }
});
test('FAIL cannot be hidden by PASS or downgraded to advisory', t => {
  const f = fixture(t);
  f.record.checks.push({ ...f.record.checks[0], id: 'TC-FAILED', status: 'FAIL', summary: '상태 보존 실패' }); f.saveRecord();
  assert.throws(() => evaluateAssessment(f.context(), f.assessment), error('review-verdict-conflict'));
  f.issue('AC-1', 'advisory');
  f.assessment.findings[0].evidence = [{ type: 'verification', artifactId: 'verification', checkId: 'TC-FAILED' }];
  assert.throws(() => evaluateAssessment(f.context(), f.assessment), error('review-verdict-conflict'));
  f.assessment.findings[0].severity = 'blocking';
  assert.equal(evaluateAssessment(f.context(), f.assessment).payload.status, 'changes-requested');
});
test('요약 길이 초과와 실행 누락을 구분하고 질문을 해당 기준에만 연결한다', t => {
  const f = fixture(t);
  f.record.checks[0].summary = 'a'.repeat(8192);
  f.saveRecord();
  assert.equal(f.context().gaps.length, 0);
  f.record.checks[0].summary += 'b';
  f.saveRecord();
  const invalid = readinessAssessment(f.context());
  assert.equal(invalid.questions.length, 1);
  assert.match(invalid.questions[0].reason, /checks\.0\.summary.*8193\/8192/);
  f.record.checks[0].summary = '정상';
  f.record.checks.pop();
  f.saveRecord();
  const context = f.context();
  const partial = readinessAssessment(context);
  assert.deepEqual(partial.questions[0].criterionIds, ['AC-2']);
  assert.deepEqual(evaluateAssessment(context, partial).payload.checkedCriteria, []);
  f.request.artifacts = f.request.artifacts.filter(a => a.kind !== 'verification');
  f.sync();
  const absent = readinessAssessment(f.context());
  assert.equal(absent.questions.length, 1);
  assert.deepEqual(absent.questions[0].criterionIds, ['AC-1', 'AC-2']);
});

test('stale, malformed, duplicate and unknown verification records become readiness gaps', t => {
  for (const scenario of ['stale', 'malformed', 'duplicate', 'unknown', 'uncovered']) {
    const f = fixture(t);
    if (scenario === 'stale') f.record.subjectHash = '0'.repeat(64);
    if (scenario === 'duplicate') f.record.checks.push(f.record.checks[0]);
    if (scenario === 'unknown') f.record.checks[0].criterionIds = ['missing'];
    if (scenario === 'uncovered') f.record.checks.pop();
    f.saveRecord();
    if (scenario === 'malformed') { f.bodies.verification = '{"summary":"PASS"}'; f.sync(); }
    const context = f.context();
    assert.ok(context.gaps.length > 0, scenario);
    assert.equal(evaluateAssessment(context, readinessAssessment(context)).payload.status, 'needs-context');
    assert.throws(() => evaluateAssessment(context, f.assessment), error('review-verdict-conflict'));
  }
});
test('NOT_RUN and SKIP retain known failures but never mark criteria checked', t => {
  for (const status of ['NOT_RUN', 'SKIP'] as const) {
    const f = fixture(t); f.record.checks[0].status = 'FAIL'; f.record.checks[1].status = status; f.saveRecord();
    const context = f.context(), evaluated = evaluateAssessment(context, readinessAssessment(context));
    assert.equal(evaluated.payload.status, 'needs-context');
    assert.deepEqual(evaluated.payload.checkedCriteria, []);
    assert.equal(evaluated.payload.findings[0].severity, 'blocking');
    assert.match(evaluated.payload.questions[0].reason, /미실행·생략/);
  }
});
test('missing stage inputs are reported even when other sources exist', t => {
  for (const [kind, removed] of [['plan', 'test-spec'], ['plan', 'plan'], ['implementation', 'code'], ['implementation', 'requirements']] as const) {
    const f = fixture(t, kind); f.request.artifacts = f.request.artifacts.filter(artifact => artifact.id !== removed); f.sync();
    const context = f.context();
    assert.ok(context.gaps.some(gap => gap.question.includes(removed)));
    assert.equal(evaluateAssessment(context, readinessAssessment(context)).payload.status, 'needs-context');
  }
});

test('criteria and non-verification input changes invalidate old execution evidence', t => {
  for (const change of ['criterion', 'input', 'revision']) {
    const f = fixture(t);
    if (change === 'criterion') f.request.criteria[0].description += ' 강화된 조건';
    if (change === 'input') f.bodies.code += '// changed snapshot\n';
    if (change === 'revision') f.request.binding.requirementRevision += 1;
    f.sync();
    const context = f.context();
    assert.ok(context.gaps.some(gap => gap.reason.includes('대상 해시')));
    assert.equal(evaluateAssessment(context, readinessAssessment(context)).payload.status, 'needs-context');
  }
});

test('review size limits reject excess criteria before generating a partial assessment', t => {
  const f = fixture(t);
  f.request.criteria = Array.from({ length: 257 }, (_, index) => ({ id: 'AC-' + index, description: '조건' }));
  f.sync();
  assert.throws(() => f.context(), error('review-input-invalid'));
});
