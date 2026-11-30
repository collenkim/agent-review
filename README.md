# agent-review

계획과 구현을 독립적으로 검토하고 근거 있는 지적을 반환한다.

현재는 **초기 프로젝트**다. 역할 지침, 버전이 있는 JSON 계약, 계약·파일 검증 CLI와 자동 검사를 제공한다. 실제 모델 실행과 기존 세 프로젝트 연결은 후속 구현이다. 기본 브랜치는 `master`다.

## 실행

Node.js `>=24.19.0 <25`를 사용한다.

```powershell
npm.cmd --prefix ../code-agent/packages/worker-contracts ci --ignore-scripts --no-audit --no-fund
npm.cmd --prefix ../code-agent/packages/worker-contracts run build
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd test
node dist/src/cli.js capabilities
node dist/src/cli.js validate-request examples/request.json
```

code-agent를 형제 폴더에 체크아웃하고 공통 계약 패키지를 먼저 빌드한다. [v2 예제](examples/v2/README.md)는 현재 배정과 결과의 수신 검사를 보여준다. 수신 상태 저장은 호출자의 책임이다.

빌드만 하려면 `npm.cmd run build`를 실행한다. 전역 설치 없이 사용할 수 있다.


실제 파일 검사는 [파일 검증 계약](../code-agent/doc/artifact-verification.md)과 [실행 가능한 예제](examples/artifacts/README.md)를 따른다. `node examples/artifacts/verify.mjs`로 허용 목록·실제 바이트·현재 배정을 함께 검사할 수 있다. 파일과 수신 상태는 저장하지 않는다.

## 구조

- [작업 지침](AGENTS.md): 개발·커밋 규칙.
- [책임과 연동](docs/architecture.md): 기존 프로젝트와의 경계·후속 구현.
- [입출력 계약](docs/contracts.md): 필드·오류·검증 한계.
- `roles/`: 역할별 입력·행동·출력 지침.
- `src/contracts.ts`: 요청·결과 스키마와 연결 검사.
- `src/cli.ts`: JSON 검증 CLI.
- `examples/request.json`: 합성 자료 기반 요청.
- `tests/`: 계약·CLI 검사.

계약 검증의 valid는 형식과 연결 조건이 맞다는 뜻이다. 파일 실재·해시 일치·권한·실제 리뷰 수행을 증명하지 않는다.

## 커밋 메시지 설정

[docs/commit-convention.md](docs/commit-convention.md)를 따른다. 새 clone에서는 node scripts/git/install-commit-hooks.mjs로 로컬 훅과 템플릿을 설치한다. node --test scripts/git/commit-message.test.mjs로 검사한다.
