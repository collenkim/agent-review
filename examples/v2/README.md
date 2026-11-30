# v2 합성 예제

request.json·result.json·delivery-state.json은 합성 자료다. artifact의 파일·해시는 실제 자료가 아니다. 빌드 후 저장소 루트에서 실행한다.

```powershell
node dist/src/cli.js validate-request examples/v2/request.json
node dist/src/cli.js validate-result examples/v2/request.json examples/v2/result.json
node dist/src/cli.js prepare-acceptance examples/v2/request.json examples/v2/result.json examples/v2/delivery-state.json
```

마지막 명령은 저장 제안만 출력한다. 같은 pending 입력으로 반복하면 매번 eligible일 수 있다. 실제 호출자는 nextState와 업무 결과를 원자적으로 저장해야 중복을 거부할 수 있다. 예제를 실제 작업의 현재 상태로 사용하지 않는다.
