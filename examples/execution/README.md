# 호스트 실행 예제

[공통 실행 계약](../../../code-agent/doc/worker-execution.md)을 먼저 읽는다. host.example.json의 실행 경로·모델은 자리표시자이며 설치 환경에 맞게 별도 host.json을 작성한다. Claude를 사용할 때는 kind: claude와 해당 절대 실행 경로·모델을 지정한다.

```powershell
node dist/src/cli.js preflight host.json
$env:CODE_AGENT_LIVE_EVAL = '1'
node examples/execution/run.mjs host.json
```

preflight는 버전만 확인하고 모델을 호출하지 않는다. run.mjs는 실제 모델을 호출하므로 수동 opt-in이 필요하다. 환경 변수가 없으면 NOT_RUN을 반환한다. 저장소의 examples/review/implementation 고정 파일 목록으로 실행한다. 소유자 검사 누락과 합성 FAIL 기록이 있는 사례이며 실제 모델이 지적·자료 부족을 어떻게 반환하는지 확인한다. 사용자 작업이나 승인 상태를 저장하지 않는다. JSON 출력의 assessment·result·실행 기록을 별도로 검토한다. 명령 데이터와 합성 테스트 기록을 실제 실행으로 해석하지 않는다.

리뷰 출력의 acceptance: pending은 수신·승인이 남았다는 뜻이다. origin: input-check/modelCalled: false는 입력 검사만 수행했다는 뜻이다. 자동 시험은 이 스크립트 대신 모의 호스트를 사용한다.

## 실제 모델의 합성 사례 검사

빌드한 뒤 PowerShell에서 호스트 설정 파일을 지정한다. 실제 모델을 호출하며 비용이 발생할 수 있다. `CODE_AGENT_LIVE_EVAL=1`이 없으면 실행을 거부한다.

```powershell
$env:CODE_AGENT_LIVE_EVAL = "1"
node examples/execution/quality.mjs host.json
```

소유자 검사가 빠진 구현을 검토한 뒤 임시 사본을 수정한다. 타인 주문, 종료 주문, 본인 미처리 주문, 이미 취소한 주문의 반환값과 상태를 검사하고 새 대상 해시와 실행 기록으로 다시 검토한다. 2026-12-15 Claude Sonnet 실행에서 1차 `changes-requested`와 AC-1 지적, 네 경우의 검사 통과, 2차 `no-findings`를 확인했다.

출력의 `root`가 이번 임시 결과 폴더다. 수신·승인 상태를 바꾸지 않는다. 이 사례로 전체 모델의 품질을 보증하지 않는다.
