import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { subjectHash } from '@code-agent/worker-contracts';
import { execute, requestHash, verificationInputHash } from '../../dist/src/index.js';
import { loadExample } from '../review/load.mjs';

assert.equal(process.env.CODE_AGENT_LIVE_EVAL, '1', '실제 모델 시험은 명시적으로 켜십시오.');
const config = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const root = mkdtempSync(join(tmpdir(), 'review-quality-'));
const { request, policy } = loadExample('implementation');
const first = await execute(request, policy, config);
writeFileSync(join(root, 'before.json'), JSON.stringify(first));
assert.ok(first.modelCalled && first.result.status === 'changes-requested');
assert.ok(first.assessment.criteria.some(c => c.criterionId === 'AC-1' && c.outcome === 'issue'));

const code = `export function cancel(order, user) {
  if (order.ownerId !== user.id || order.status !== "open") return false;
  order.status = "cancelled";
  return true;
}
`;
const sha = body => createHash('sha256').update(body).digest('hex');
const project = policy.projects[0];
const bodies = new Map(request.artifacts.map(a => [a.id, readFileSync(join(project.root, a.path), 'utf8')]));
bodies.set('code', code);
bodies.set('requirements', bodies.get('requirements') + '\n입력에는 유효한 문자열 order.ownerId, user.id가 있다. 두 값이 같고 상태가 open이면 cancelled로 변경하고 true를 반환한다. 그 외에는 false를 반환한다.\n');
const record = JSON.parse(bodies.get('verification'));
project.root = root;
request.binding.subject.round = 2;
request.binding.subject.treeHash = 'sha256:' + sha(code).slice(0, 16);
request.binding.dispatchId = 'review:' + sha(code);
request.binding.taskId = 'review:r2';
request.requestId = 'corrected-implementation';
request.subjectHash = record.subjectHash = subjectHash(request.binding.subject);
for (const a of request.artifacts) {
  const input = project.inputs.find(i => i.path === a.path);
  a.path = input.path = basename(a.path);
  input.revision = a.revision = 'case-2';
  if (a.kind === 'verification') continue;
  const body = bodies.get(a.id);
  a.sha256 = sha(body);
  writeFileSync(join(root, a.path), body, { flag: 'wx' });
}
const { cancel } = await import(pathToFileURL(join(root, 'cancel.mjs')).href);
const cases = [['other', 'open', false], ['self', 'closed', false], ['self', 'open', true], ['self', 'cancelled', false]];
record.checks = cases.map(([ownerId, status, allowed], index) => {
  const order = { ownerId, status };
  assert.equal(cancel(order, { id: 'self' }), allowed);
  assert.deepEqual(order, { ownerId, status: allowed ? 'cancelled' : status });
  return { id: 'TC-' + (index + 1), criterionIds: allowed ? ['AC-1'] : ['AC-1', 'AC-2'], status: 'PASS',
    command: 'node examples/execution/quality.mjs', summary: JSON.stringify({ ownerId, status, allowed, after: order.status }) };
});
record.inputHash = verificationInputHash(request);
const data = JSON.stringify(record, null, 2);
request.artifacts.find(a => a.kind === 'verification').sha256 = sha(data);
writeFileSync(join(root, 'verification.json'), data);
policy.requestHash = requestHash(request);
const after = await execute(request, policy, config);
writeFileSync(join(root, 'after.json'), JSON.stringify(after));
console.log(JSON.stringify({ root, before: first.result.status, after: after.result.status, checks: cases.length }));
assert.ok(after.modelCalled && after.result.status === 'no-findings' && after.result.subjectHash === request.subjectHash);
