import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
function run(args: string[]) {
  const result = spawnSync(process.execPath, ['dist/src/cli.js', ...args], { cwd: root, encoding: 'utf8', windowsHide: true });
  assert.equal(result.error, undefined);
  assert.equal(result.stderr, '');
  return { code: result.status, value: JSON.parse(result.stdout) as Record<string, unknown> };
}
test('capabilities는 호스트 실행과 계획·구현 리뷰 연결을 구분한다', () => {
  const result = run(['capabilities']);
  assert.equal(result.code, 0);
  assert.equal(result.value.modelExecution, true);
  assert.equal(result.value.validation, 'contract-only');
  assert.deepEqual(result.value.codeAgentScopes, ['plan-review', 'implementation-review']);
});
test('요청 예제를 검사하고 사용법·파일 오류를 구분한다', () => {
  assert.equal(run(['validate-request', 'examples/request.json']).code, 0);
  assert.equal(run(['validate-request']).code, 2);
  assert.equal(run(['validate-request', 'examples/not-existing.json']).code, 3);
});
test('잘못된 JSON을 거절하며 입력 본문을 오류에 노출하지 않는다', () => {
  const dir = mkdtempSync(join(tmpdir(), 'agent-contract-'));
  const file = join(dir, 'invalid.json');
  try {
    writeFileSync(file, '{"synthetic-private-marker":');
    const result = run(['validate-request', file]);
    assert.equal(result.code, 1);
    assert.equal(JSON.stringify(result.value).includes('synthetic-private-marker'), false);
  } finally {
    unlinkSync(file);
    rmdirSync(dir);
  }
});
