# agent-review

계획과 구현을 독립적으로 검토하고 근거 있는 지적을 반환한다.

역할 지침, v1/v2 계약, 파일 검증과 Codex·Claude 호스트 실행 CLI를 제공한다. 리뷰는 기준별 원문 인용과 현재 대상의 실행 기록을 검사해 판정을 계산한다. 실행 결과는 초안 또는 수신 대기 결과로 반환한다. code-agent의 review worker는 구현 리뷰를, planning worker의 critic은 계획 검토를 배정·수신하여 기존 게이트에 연결한다. [실제 모델 예제](examples/execution/README.md)로 소유자 검사 누락과 수정 후 재검토를 확인했다. 기본 브랜치는 master다.

## 실행

Node.js `>=24.19.0 <25`를 사용한다.

```powershell
npm.cmd --prefix ../code-agent/packages/worker-contracts ci --ignore-scripts --no-audit --no-fund
npm.cmd --prefix ../code-agent/packages/worker-contracts run build
npm.cmd --prefix ../code-agent/packages/worker-runtime ci --ignore-scripts --no-audit --no-fund
npm.cmd --prefix ../code-agent/packages/worker-runtime run build
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd test
node dist/src/cli.js capabilities
node dist/src/cli.js validate-request examples/request.json
```

code-agent를 형제 폴더에 체크아웃하고 공통 계약 → 실행 패키지 → 워커 순서로 빌드한다. [v2 예제](examples/v2/README.md)는 현재 배정과 결과의 수신 검사를 보여준다. 수신 상태 저장은 호출자의 책임이다.

빌드만 하려면 `npm.cmd run build`를 실행한다. 전역 설치 없이 사용할 수 있다.


실제 파일 검사는 [파일 검증 계약](../code-agent/doc/artifact-verification.md)과 [실행 가능한 예제](examples/artifacts/README.md)를 따른다. `node examples/artifacts/verify.mjs`로 허용 목록·실제 바이트·현재 배정을 함께 검사할 수 있다. 파일과 수신 상태는 저장하지 않는다.

호스트 실행은 [실행 계약](../code-agent/doc/worker-execution.md)과 [수동 예제](examples/execution/README.md)를 따른다. preflight는 버전만 확인하며 execute는 실제 모델을 호출한다. 자동 시험은 모의 호스트를 사용한다.

리뷰 동작은 [근거 리뷰 정책](docs/review-policy.md)을 따른다. 실제 파일과 합성 평가서로 [계획·구현 예제](examples/review/README.md)를 검사할 수 있다. 필수 자료 부족은 모델 호출 없이 needs-context로 반환한다.

## 구조

- [작업 지침](AGENTS.md): 개발·커밋 규칙.
- [책임과 연동](docs/architecture.md): 기존 프로젝트와의 경계·후속 구현.
- [입출력 계약](docs/contracts.md): 필드·오류·검증 한계.
- `roles/`: 역할별 입력·행동·출력 지침.
- `src/contracts.ts`: 요청·결과 스키마와 연결 검사.
- `src/cli.ts`: 계약·파일 검증과 호스트 실행 CLI.
- `src/execution.ts`: 검증된 입력·역할·근거 평가서 연결.
- `src/review-policy.ts`: 입력 준비·줄 인용·실행 증거·최종 판정.
- `src/review-schema.ts`: 평가서·실행 기록 계약과 기능 정보.
- `examples/request.json`: 합성 자료 기반 요청.
- `tests/`: 계약·CLI 검사.

계약 검증의 valid는 형식과 연결 조건이 맞다는 뜻이다. 파일 실재·해시 일치·권한·실제 리뷰 수행을 증명하지 않는다.

## 커밋 메시지 설정

[docs/commit-convention.md](docs/commit-convention.md)를 따른다. 새 clone에서는 node scripts/git/install-commit-hooks.mjs로 로컬 훅과 템플릿을 설치한다. node --test scripts/git/commit-message.test.mjs로 검사한다.

code-agent 연결 설정·수신·문서 복원은 [외부 구현 리뷰 연결](../code-agent/doc/review-worker.md), 계획 critic의 지적·질문·교차 조건은 [외부 계획 워커](../code-agent/doc/planning-worker.md)를 따른다. prepare-dispatch는 입력을 검사하고 초기 delivery를 반환하며, prepare-execution-acceptance는 실행 봉투 전체와 현재 수신 상태를 재검증한다. 이 명령들은 호출자 상태를 저장하지 않는다.
