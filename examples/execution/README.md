# 호스트 실행 예제

[공통 실행 계약](../../../code-agent/doc/worker-execution.md)을 먼저 읽는다. host.example.json의 실행 경로·모델은 자리표시자이며 설치 환경에 맞게 별도 host.json을 작성한다. Claude를 사용할 때는 kind: claude와 해당 절대 실행 경로·모델을 지정한다.

```powershell
node dist/src/cli.js preflight host.json
$env:CODE_AGENT_LIVE_EVAL = '1'
node examples/execution/run.mjs host.json
```

preflight는 버전만 확인하고 모델을 호출하지 않는다. run.mjs는 실제 모델을 호출하므로 수동 opt-in이 필요하다. 환경 변수가 없으면 NOT_RUN을 반환한다. 저장소의 examples/artifacts/input.md 한 파일만 허용하고 해당 예제 요청으로 실행한다. 사용자 작업이나 승인 상태를 저장하지 않는다. JSON 출력의 초안·판정과 실행 기록을 별도로 검토한다.

계획 출력의 publication: pending과 리뷰 출력의 acceptance: pending은 파일 발행·수신·승인이 남았다는 뜻이다. 자동 시험은 이 스크립트 대신 모의 호스트를 사용한다.
