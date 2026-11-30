# 근거 리뷰 예제

```powershell
node examples/review/verify.mjs plan
node examples/review/verify.mjs implementation
```

모델 없이 실제 예제 파일의 해시·줄 인용·판정 규칙을 검사한다. plan은 요구·계획·테스트 연결이 있는 no-findings, implementation은 소유자 검사 누락과 연결된 FAIL을 보존하는 changes-requested 예제다.

verification.json의 command·상태·요약은 **합성 자료**다. 실제 테스트를 실행한 결과가 아니며 명령도 실행하지 않는다. 정답으로 제공한 assessment를 검사하는 예제이지 모델의 결함 발견 능력 평가가 아니다.

load.mjs는 이 폴더의 고정 파일 목록만 허용하는 정책을 생성한다. 기존 examples/artifacts는 파일·수신 계약 전용 사례로 유지한다. 실제 모델 호출은 [수동 실행 예제](../execution/README.md)를 따른다.
