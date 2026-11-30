import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute, sep } from 'node:path';
import { createHash } from 'node:crypto';
import type { TestContext } from 'node:test';
import { captureContext, type HostConfig } from '@code-agent/worker-runtime';
import { subjectHash } from '@code-agent/worker-contracts';
import type { ArtifactPolicy } from '@code-agent/worker-contracts/artifacts';
import { requestHash, validateRequest, type ReviewRequestV2 } from '../src/contracts.js';
import { reviewContext, verificationInputHash } from '../src/review-policy.js';
import { type Assessment, type Citation, type VerificationRecord } from '../src/review-schema.js';

const fake = new URL('../../../code-agent/packages/worker-runtime/tests/fixtures/host.mjs', import.meta.url).href;
export function fixture(t: TestContext, kind: 'plan' | 'implementation' = 'implementation') {
  const root = fs.mkdtempSync(join(tmpdir(), 'review-policy-test-'));
  t.after(() => {
    const delta = relative(tmpdir(), root);
    assert.ok(delta && !isAbsolute(delta) && delta !== '..' && !delta.startsWith('..' + sep));
    fs.rmSync(root, { recursive: true, force: true });
  });
  const request: ReviewRequestV2 = JSON.parse(fs.readFileSync(new URL('../../examples/v2/request.json', import.meta.url), 'utf8'));
  request.kind = kind;
  if (kind === 'plan') request.binding.subject = { kind: 'plan-review', sourceInputHash: 'sha256:' + 'a'.repeat(16), planHash: 'sha256:' + 'b'.repeat(16) };
  request.subjectHash = subjectHash(request.binding.subject);
  const record: VerificationRecord = {
    schema: 'agent-review.verification', schemaVersion: 1, subjectHash: request.subjectHash, inputHash: '0'.repeat(64),
    checks: request.criteria.map((criterion, index) => ({ id: 'TC-' + (index + 1), criterionIds: [criterion.id],
      status: 'PASS', command: 'synthetic-test ' + (index + 1), summary: '합성 실행 기록: 기준을 만족했다는 보고' })),
  };
  const bodies: Record<string, string> = {
    requirements: '\uFEFF본인 주문만 취소한다.\r\n거부 시 상태를 보존한다.\r\n',
    plan: '소유자와 상태를 검사한 후 변경한다.\n거부 경로의 상태 보존을 검증한다.\n',
    'test-spec': 'TC-1: 타인 주문 취소를 거부한다.\nTC-2: 거부 시 원래 상태를 비교한다.\n',
    code: 'export function cancel(order, user) {\n  if (order.owner !== user || order.status !== "open") return false;\n  order.status = "cancelled"; return true;\n}\n',
    verification: JSON.stringify(record, null, 2) + '\n',
  };
  request.artifacts = Object.keys(bodies).filter(key => kind === 'implementation' || !['code', 'verification'].includes(key)).map(key => ({
    id: key, projectId: request.projectId, kind: key as ReviewRequestV2['artifacts'][number]['kind'],
    path: key + '.txt', revision: 'fixture:1', sha256: '',
  }));
  const policy: ArtifactPolicy = {
    schema: 'agent-worker.artifact-policy', schemaVersion: 1, requestHash: '',
    limits: { maxFileBytes: 65536, maxTotalBytes: 262144 },
    projects: [{ projectId: request.projectId, root, inputs: [], outputs: [] }],
  };
  const sync = () => {
    for (const artifact of request.artifacts) {
      const bytes = Buffer.from(bodies[artifact.id]);
      fs.writeFileSync(join(root, artifact.path), bytes);
      artifact.sha256 = createHash('sha256').update(bytes).digest('hex');
    }
    policy.projects[0].inputs = request.artifacts.map(artifact => ({ path: artifact.path, type: 'file', revision: artifact.revision }));
    policy.requestHash = requestHash(request);
  };
  sync();
  record.inputHash = verificationInputHash(request);
  bodies.verification = JSON.stringify(record, null, 2) + '\n';
  sync();
  const cite = (artifactId: string, startLine = 1, endLine = startLine): Citation => ({
    type: 'lines', artifactId, startLine, endLine, quote: bodies[artifactId].split(/\r\n|\n|\r/).slice(startLine - 1, endLine).join('\n'),
  });
  const assessment: Assessment = {
    schema: 'agent-review.assessment', schemaVersion: 1,
    criteria: request.criteria.map((criterion, index) => ({
      criterionId: criterion.id, outcome: 'no-issue', explanation: '합성 자료의 요구·설계·검증 연결을 확인했습니다.',
      evidence: kind === 'plan' ? [cite('requirements'), cite('plan'), cite('test-spec')]
        : [cite('requirements'), cite('plan'), cite('code', 1, 4), { type: 'verification', artifactId: 'verification', checkId: 'TC-' + (index + 1) }],
    })),
    findings: [], questions: [],
  };
  const audit = join(root, 'host-audit.json');
  const config = (output: unknown = assessment, host: HostConfig['kind'] = 'codex'): HostConfig => {
    const executable = join(root, 'host.mjs');
    const assertion = "import assert from 'node:assert/strict';\nimport { writeFileSync } from 'node:fs';\n" +
      'writeFileSync(' + JSON.stringify(audit) + ', "started");\n' +
      'let input = ""; process.stdin.setEncoding("utf8"); process.stdin.on("data", chunk => { input += chunk; });\n' +
      'process.stdin.on("end", () => { if (!input) return; const job = ' +
      (host === 'codex' ? 'JSON.parse(input.trim().split("\\n").map(line => JSON.parse(line)).find(row => row.method === "turn/start").params.input[0].text)' : 'JSON.parse(input)') +
      '; assert.deepEqual(job.documents[0].lines, ' + JSON.stringify(bodies[request.artifacts[0].id].split(/\r\n|\n|\r/)) +
      '); assert.equal(job.reviewPolicyVersion, 1); assert.equal(job.documents[0].text, undefined); });\n';
    fs.writeFileSync(executable, assertion + 'import { run } from ' + JSON.stringify(fake) + ';\nrun(' +
      JSON.stringify({ kind: host, output, forbidden: root }) + ');\n');
    return { schema: 'agent-worker.host', schemaVersion: 1, kind: host, executable, model: 'test-model',
      timeoutMs: 5000, maxPromptBytes: 65536, maxOutputBytes: 65536 };
  };
  const context = () => {
    const checked = validateRequest(request) as ReviewRequestV2;
    return reviewContext(checked, captureContext(requestHash(checked), checked.artifacts, policy, 65536).documents);
  };
  const saveRecord = () => { bodies.verification = JSON.stringify(record, null, 2) + '\n'; sync(); };
  const issue = (criterionId = 'AC-1', severity: 'blocking' | 'advisory' = 'blocking') => {
    const row = assessment.criteria.find(row => row.criterionId === criterionId)!;
    row.outcome = 'issue';
    assessment.findings.push({ id: 'F-' + (assessment.findings.length + 1), severity, criterionIds: [criterionId],
      description: '수락 기준에 대한 합성 결함', impact: '기대 동작이 보장되지 않습니다.', recommendation: '관련 분기와 회귀 검사를 보완하세요.',
      evidence: [cite(kind === 'plan' ? 'plan' : 'code')] });
  };
  return { root, request, policy, bodies, record, assessment, audit, sync, saveRecord, cite, config, context, issue };
}
