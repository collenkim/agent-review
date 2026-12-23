# 근거 리뷰 정책 v1

리뷰는 모든 수락 기준의 검토 상태와 실제 자료 인용을 남긴다. 모델은 기준별 설명·지적·질문을 작성하고, 워커는 자료 일치·참조·판정의 모순을 검사하여 최종 상태를 계산한다. 이 검사는 인용한 내용으로부터 내린 의미적 결론의 정확성이나 실행 기록의 진실성을 자동 증명하지 않는다.

## 입력 준비

v2 요청·파일 정책·해시 검사를 통과한 자료만 사용한다. 파일 검사에서 캡처한 바이트를 다시 열지 않고 CRLF/LF/CR 기준 줄 배열로 나눠 모델에 전달한다. 공백·BOM은 유지하고 첫 줄 번호는 1이다.

| 검토 종류 | 비어 있지 않아야 하는 자료 종류 |
|---|---|
| plan | request 또는 requirements, plan, test-spec |
| implementation | request 또는 requirements, plan, code 또는 diff, verification |

종류가 있다는 사실은 내용이 충분하다는 뜻이 아니다. 실제 호출자·테스트 단언·업무 정책이 부족하면 모델도 needs-context로 요청해야 한다. 요구 기준·자료는 각각 최대 256개, ID는 최대 200자다.

필수 종류가 없거나 구현 실행 기록에 문제가 있으면 모델과 버전 조회를 시작하지 않는다. origin: input-check, modelCalled: false, execution: null로 모든 기준을 needs-context 처리한다. 확인 가능한 FAIL은 blocking 지적으로 보존한다. 내용 검토를 수행한 것으로 표시하지 않는다.

## 구현 실행 기록

kind: verification 파일은 다음 JSON이어야 한다.

```json
{
  "schema": "agent-review.verification",
  "schemaVersion": 1,
  "subjectHash": "<현재 request.subjectHash>",
  "inputHash": "<verificationInputHash(request)>",
  "checks": [
    {
      "id": "TC-1",
      "criterionIds": ["AC-1"],
      "status": "PASS",
      "command": "실제로 수행한 명령",
      "summary": "관찰한 결과"
    }
  ]
}

```

verificationInputHash는 검증된 v2 요청에서 verification 참조만 제외한 전체 요청의 정규 JSON SHA-256이다. 실행 기록 자체의 해시 순환을 피하면서 기준 내용·배정·요구 개정·다른 입력 참조의 경로/개정/바이트 해시를 묶는다. 결과나 모델이 이 값을 정하게 하지 않는다.

호출자는 실제 검증 결과를 현재 요청에 연결해 기록한다. 기존 code-agent 검증 JSON과 직접 호환하는 형식이 아니며 변환·신뢰 검사는 후속 런타임 연결에서 수행한다. 해시만 맞춰 오래된 기록을 새 대상의 실행 증거로 바꾸면 안 된다.

- 실행 기록의 JSON 오류, 필드 형식, 대상·입력 해시 불일치, 실행 ID 중복과 기준 참조 오류는 `needs-context` 질문의 사유에서 구분한다. 잘못된 기록은 파일 ID와 함께 최대 10건까지 표시한다. command와 summary는 각각 8192자까지이며 초과 시 필드 경로와 실제 길이를 알린다.
- checks는 파일당 최소 1개이며 전체 최대 256개다. 같은 파일의 check ID와 각 criterionIds는 중복할 수 없다. 기준은 요청에 있어야 한다.
- 각 기준에 실행 항목이 있어야 한다. 하나라도 NOT_RUN/SKIP이 남으면 입력 부족이다. 실패는 실제로 실행한 결과이므로 FAIL만으로 모델 호출을 막지는 않는다.
- PASS와 FAIL이 함께 있으면 FAIL을 지우지 않는다. 해당 기준과 실패 check를 인용하는 blocking finding이 필수다.
- command는 보고 데이터이며 이 워커가 실행하지 않는다. 호출자 제공 기록은 서명된 실행 증명이나 사용자 승인과 다르다.

## 기준별 판단과 인용

모델 출력은 schema: agent-review.assessment, schemaVersion: 1과 다음 목록이다.

| 목록 | 항목 |
|---|---|
| criteria | criterionId, outcome(no-issue/issue/needs-context), explanation, evidence |
| findings | id, severity(blocking/advisory), criterionIds, description, impact, recommendation, evidence |
| questions | id, criterionIds, question, reason |

모든 기준을 정확히 한 번 기록한다. 모든 지적·질문은 존재하는 기준에 연결하며 ID와 criterionIds를 중복하지 않는다. criteria/findings/questions는 각각 최대 256개다.

- no-issue: 질문과 지적이 없어야 하며 그 단계의 필수 자료 종류를 모두 인용한다. 구현은 해당 기준의 PASS check도 인용한다.
- issue: 해당 기준의 지적이 있어야 하고 질문은 없어야 한다. 기준의 evidence도 비워 둘 수 없다.
- needs-context: 해당 기준에 질문이 필요하다. 이미 확인한 지적은 함께 남길 수 있다. checkedCriteria에는 포함하지 않는다.
- findings는 최소 하나의 근거가 필요하다. 계획에서는 plan/test-spec, 구현에서는 code/diff/verification 중 하나를 인용한다. 영향과 수정 방향도 반드시 설명한다.

인용에는 두 형식이 있다.

| type | 필드와 검사 |
|---|---|
| lines | artifactId, startLine, endLine, quote. 1부터 시작하는 포함 범위 전체를 LF로 연결한 내용과 정확히 같아야 함 |
| verification | artifactId, checkId. 현재 요청에 연결된 유효한 실행 기록의 check를 참조하고 관련 기준이 겹쳐야 함 |

한 목록의 인용은 최대 32개, 줄 인용은 최대 80줄·8192자다. 공백·BOM 제거, 부분 문자열, 범위 밖 줄, 중복 인용, 알 수 없는 파일/check는 거부한다. 원시 파일 해시는 줄바꿈을 정규화하지 않고, quote 대조에만 LF를 사용한다. 같은 check ID가 다른 파일에 있으면 artifactId로 구분한다.

## 최종 판정과 결과

누락과 미실행은 사유별로 묶고 해당 수락 기준만 질문의 `criterionIds`에 담는다. 자료 전체에 영향을 주는 오류는 모든 기준에 연결한다. 입력 검사에서 모델을 호출하지 않으면 나머지 기준도 검토 전으로 남는다. 질문과 기준을 함께 표시할 때는 실행 봉투의 `assessment.questions`와 `result.questions`를 ID로 연결한다. 지적의 줄 범위와 실행 항목 ID는 `assessment.findings[].evidence`에서 확인한다.

우선순위는 needs-context → changes-requested → no-findings다. 하나라도 미확인 기준이 있으면 지적을 보존한 needs-context, 모든 기준을 검토하고 지적이 있으면 changes-requested, 모두 검토하고 지적이 없으면 no-findings다. advisory도 지적에 포함한다.

execute는 agent-review.execution **v2**를 반환한다. reviewPolicyVersion: 1, origin(model/input-check), modelCalled, verification, execution, assessment, assessmentHash, result, acceptance: pending을 갖는다. assessmentHash는 평가서 전체의 정규 JSON 해시다. result는 기존 v2 계약을 유지하며 지적의 artifactIds·설명·검토 기준·판정을 평가서에서 계산한다. 모델이 resultId·binding·최종 status를 쓰면 거부한다. 수신·재전송 시 전체 실행 봉투와 resultId를 함께 보관한다.

CLI는 모델을 호출했으면 status: executed / validation: review-evidence, 입력 부족이면 status: needs-context / validation: review-readiness다. 둘 다 정상 반환은 종료 코드 0이다. 소비자는 종료 코드만으로 리뷰 통과를 판단하면 안 된다.

## 별도 근거 재검사

```powershell
node dist/src/cli.js verify-assessment request.json assessment.json policy.json
```

verifyAssessment(request, assessment, policy)는 모델을 호출하지 않고 실제 파일을 다시 검증하여 평가서 인용·판정과 파생 payload를 돌려준다. 최대 1MiB 입력 캡처 한도가 있다. 현재 입력이 부족한 경우에는 워커가 생성하는 준비 상태 평가서만 통과한다.

기존 validate-result·prepare-acceptance·prepare-verified-acceptance는 기존 결과/수신/파일 계약을 유지한다. assessment를 검사하거나 실행 봉투와 result의 일치를 대신 보증하지 않는다. 후속 런타임 어댑터는 현재 요청·평가서·파생 payload·result를 대조하고, 최신 배정 확인과 CAS 저장을 적용해야 한다.

새 오류는 review-input-invalid(입력 한도/자료 대응), review-assessment-invalid(형식), review-reference-invalid(참조), review-evidence-mismatch(내용 인용), review-verdict-conflict(판정 모순)다. 오류는 본문·절대 루트·원시 파서 메시지를 노출하지 않는다.

## 검증과 남은 연결

[실행 예제](../examples/review/README.md)는 합성 평가서와 실제 파일을 대조한다. 자동 시험은 모의 호스트의 응답도 검사한다. 실제 모델의 결함 발견 능력·오탐률은 수동 평가가 필요하다. [검증 기록](../../code-agent/doc/reviews/2026-11-30-review-evidence-validation.md)에 이번 결과와 미실행 범위를 기록한다.

code-agent의 선택 어댑터가 계획·구현 리뷰 결과를 기존 게이트에 연결한다. [계획 critic](../../code-agent/doc/planning-worker.md)과 [구현 리뷰](../../code-agent/doc/review-worker.md)의 수신 계약을 따른다. 이 프로젝트는 승인·완료 상태와 대상 코드를 수정하지 않는다.
