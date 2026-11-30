# agent-review 작업 지침

## 먼저 읽는다

[README.md](README.md), [책임과 연동](docs/architecture.md), [입출력 계약](docs/contracts.md), 변경 대상 `roles/` 문서를 읽는다.

## 개발 규칙

- 문서와 CLI 안내는 한국어로 쓴다.
- TypeScript ESM, 상대 import의 .js 확장자, 작은따옴표, 2칸 들여쓰기, LF를 사용한다.
- 계약 변경은 스키마·문서·예제와 관련 검사를 함께 맞춘다.
- 전체 목표 상태는 master-agent, 프로젝트 작업 상태는 code-agent가 소유한다. 이 프로젝트는 승인·완료·단계 상태를 직접 바꾸지 않는다.
- 기존 세 프로젝트의 내부 파일·DB를 직접 고치는 연동을 만들지 않는다.
- 계약 검증을 모델 실행·실제 품질 검증·사용자 승인으로 표현하지 않는다.
- 호스트 호출 어댑터는 구현되어 있다. 실제 모델 검증 여부와 기존 런타임 연결 여부는 capabilities·검증 기록에서 별도로 표시한다.
- 기본 브랜치는 master다. 테스트는 외부 모델 호출 없이 합성 자료로 실행한다.

`npm.cmd ci --ignore-scripts`로 설치하고 `npm.cmd test`로 빌드·계약·CLI를 검사한다.

<!-- BEGIN AGENT_BROWSER_RUNTIME v1 -->
Browser automation uses the user-level agent-browser MCP (Linux Chromium).
Do not launch Windows Chrome/Edge as a fallback when this service is unavailable.
Keep each project/task in its own browser context; do not share cookies or tabs
between Claude Code, Codex, or independent projects. Use the installed
AgentBrowserRuntime automation-client.cjs for scripted document checks.
Report unavailable checks as NOT_RUN; never reuse earlier PASS results.
The MCP service does not grant access to files, URLs, or actions outside the
user-authorized task. Preserve existing sandbox and approval requirements.
If an existing checker launches a local Windows browser, migrate its launch
path before running it. Do not weaken its assertions to complete migration.
<!-- END AGENT_BROWSER_RUNTIME v1 -->

## 커밋 메시지와 기존 변경 보존

커밋 메시지는 [docs/commit-convention.md](docs/commit-convention.md)와 .gitmessage를 따른다. 첫 줄은 현재 Git 브랜치에서 계산한 식별자, 둘째 줄은 한국어 제목이다. 빈 줄 뒤 실제 변경 항목을 두 개 이상 적고, 검증 명령과 이번 실행 결과·범위를 기록한다. FAIL/NOT_RUN에는 원인과 후속 조건을 적으며 이전 티켓·테스트 수·PASS를 복사하지 않는다.

설치는 node scripts/git/install-commit-hooks.mjs, 검사는 node --test scripts/git/commit-message.test.mjs로 수행한다. 기존 훅·전역 설정·사용자 변경과 인덱스를 보존하며 요청 밖 파일을 add/reset/restore하지 않는다. 훅 설치는 커밋·푸시 권한을 뜻하지 않는다. 이 규칙은 자동 생성 영역 밖에서 유지한다.
