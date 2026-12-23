# 입출력 계약

binding·원본 매핑·수신 규약은 [공통 인계 계약](../../code-agent/doc/worker-handoff.md)을 따른다. 구현은 @code-agent/worker-contracts를 공유한다.

[파일 검증 계약](../../code-agent/doc/artifact-verification.md)은 호출자가 제공하는 접근 정책과 실제 바이트 검사 규칙을 정의한다.

## 버전과 명령

요청·결과 v1과 v2를 검증한다. v1 예제와 해시는 유지한다. v2는 배정 연결이 필수이며 수신 검사는 v2만 지원한다. v1을 자동 승격하지 않는다.

capabilities의 integrations.codeAgent는 true이며 codeAgentScopes는 plan-review·implementation-review다. 각각 명시적인 planning worker의 critic·review worker 경로를 뜻한다. 승인 권한이나 실제 모델 품질 검증을 의미하지 않는다.

| 명령 | 동작 |
|---|---|
| capabilities | 역할·명령·계약 버전·모델 및 연동 구현 여부 |
| validate-request <request.json> | 요청 형식·중복 ID·역할 연결 |
| validate-result <request.json> <result.json> | 결과 형식·요청 연결·상태 일관성 |
| prepare-acceptance <request.json> <result.json> <delivery-state.json> | 현재 배정과 대조한 수신 영수증 저장 제안 |
| verify-request <request.json> <policy.json> | v2 입력의 실제 파일·접근 범위·개정·SHA-256 검사 |
| verify-result <request.json> <result.json> <policy.json> | 요청·결과 연결과 입력·산출물 파일 검사 |
| prepare-verified-acceptance <request.json> <result.json> <delivery-state.json> <policy.json> | 현재 배정과 파일을 함께 검사한 수신 제안 |
| preflight <host.json> | 호스트 버전만 확인, 모델 호출 없음 |
| execute <request.json> <policy.json> <host.json> | v2 입력 준비·호스트 호출·근거 평가서 검사, 파일·작업 상태 저장 없음 |
| verify-assessment <request.json> <assessment.json> <policy.json> | 실제 파일·실행 기록과 평가서 인용·판정 재검사, 모델 호출 없음 |
| help | 명령 목록 |

stdout은 JSON 하나다. 종료 코드는 성공 0, JSON·계약·호스트 실행 오류 1, 사용법 오류 2, 파일 접근 오류 3이다. validate는 status: valid, validation: contract-only를 반환한다. prepare-acceptance는 status: eligible, validation: delivery-contract-only와 expectedRevision·expectedStateHash·nextState를 반환한다. 입력 파일은 수정하지 않는다.

## 참조

Artifact는 id·projectId·kind·path·revision·sha256을 갖는다. kind는 request, policy, contract, code, requirements, design, plan, test-spec, verification, diff 중 하나다. path는 저장소 기준 슬래시 상대 경로다. 절대 경로·상위 이동·역슬래시·콜론·빈 경로 조각을 거부한다. revision은 호출자의 커밋 또는 스냅샷 식별자이고 sha256은 소문자 64자리다.

validate 명령은 형식만 검사한다. verify 명령은 별도 정책으로 허용한 프로젝트·경로·개정과 실제 파일 바이트를 대조하며 심볼릭 링크·junction·하드 링크를 거부한다. Artifact는 agent-knowledge ItemRef와 다른 계약이다. 입력은 명시적으로 허용한 다른 프로젝트의 근거도 담을 수 있다. examples/v2는 형식 예제, examples/artifacts는 실제 파일 검증 예제다.

## 요청

공통 필드는 schema: agent-review.request, schemaVersion: 1 또는 2, requestId, projectId다.

- kind: plan / implementation.
- subjectHash: v1은 호출자가 고정한 대상 식별값, v2는 subjectHash(binding.subject).
- criteria: id·description을 가진 검토 기준 목록.
- artifacts: 요구·계획·코드·실행 증거 등 입력 참조, 최소 1개.

v2에는 binding이 필수다. kind: plan은 subject.kind: plan-review, implementation은 implementation-review와 연결하며 subjectHash도 일치해야 한다. v2 requestId·projectId·binding 식별자는 앞뒤 공백을 보정하지 않는다. 기타 일반 문자열은 기존 규칙대로 정리한다. 알 수 없는 필드와 지원하지 않는 버전은 거부한다.

## 결과

공통 필드는 schema: agent-review.result, schemaVersion, requestId, inputHash다. 요청과 결과의 버전은 같아야 한다. v2는 projectId·binding을 그대로 반환하고 재전송에도 유지되는 resultId를 추가한다.

- kind·subjectHash는 요청과 일치해야 한다.
- status: no-findings / changes-requested / needs-context.
- checkedCriteria: 검토한 기준 ID.
- findings: id·severity(blocking/advisory)·criterionIds·artifactIds·description.
- questions: id·question·reason.

needs-context에는 질문이 있어야 한다. 그 외 상태는 모든 기준을 검토하고 질문이 없어야 한다. no-findings는 지적이 없을 때, changes-requested는 지적이 있을 때만 유효하다. 지적은 입력의 기준·자료를 참조해야 한다. advisory만 있을 때의 진행 여부는 호출자가 정한다.

결과 상태는 워커의 제출·판정이다. 수신 상태 accepted도 결과를 받았다는 뜻이며 승인·테스트 성공·전체 완료를 대신하지 않는다.

## 해시와 수신 검사

requestHash(request)를 사용한다. v1은 파싱 후 필드 정의 순서의 JSON을, v2는 검증된 전체 요청의 객체 키를 재귀적으로 정렬한 JSON을 UTF-8 SHA-256으로 해시한다. 배열 순서는 유지한다. 원시 파일 바이트의 해시와 다르다. 기존 축약 해시는 binding 안에 그대로 보존한다.

validateResult는 주어진 요청·결과끼리만 대조한다. 오래된 쌍도 통과할 수 있으므로 수신에는 prepareAcceptance(request, result, currentState)를 사용한다. createDeliveryState는 배정 때 한 번 호출해 저장한다. 수신 때마다 pending 상태를 재생성하면 안 된다.

호출자는 최신 배정 슬롯에서 상태를 읽고, 잠금/트랜잭션 안에서 assertCurrentDelivery로 재확인한 뒤 영수증과 업무 결과를 원자적으로 저장한다. 취소·재배정 시 revision도 증가시킨다. 함수와 CLI는 저장·잠금·단계 이동을 수행하지 않는다.

오류 코드는 공통 계약의 binding-mismatch, input-mismatch, stale-request, inactive-dispatch, duplicate-result, conflicting-result, concurrent-update 등을 따른다. v1 수신·버전 혼용은 unsupported-handoff-version, 구조 오류는 CLI에서 invalid-contract다.

해시는 실행 주체·업무적 정확성을 증명하지 않는다. 실제 파일 검사는 verifyRequestArtifacts·verifyResultArtifacts·prepareVerifiedAcceptance로 수행한다. 정책 발급·고정 스냅샷·실행 출처 확인·런타임 저장 연결은 호출자의 책임이다. 독립 실행 어댑터는 새 세션과 실행 기록을 관찰하지만 기존 런타임 수신·저장을 대신하지 않는다.

## 파일 검사와 수신

정책은 schema: agent-worker.artifact-policy, schemaVersion: 1이며 현재 requestHash, 프로젝트별 실제 절대 root, 입력·산출물의 별도 허용 경로와 revision, 파일당·전체 크기 한도를 갖는다. 모델이 반환한 정책을 신뢰하지 않는다. 필드와 오류 코드는 [파일 검증 계약](../../code-agent/doc/artifact-verification.md)을 따른다.

verifyRequestArtifacts(request, policy)는 요청 입력을, verifyResultArtifacts(request, result, policy)는 결과 연결과 참조 파일을 검사한다. planning은 결과 산출물도 확인하며 review는 요청의 입력 목록 전체를 확인한다. v1 파일 검사 요청은 unsupported-handoff-version으로 거부한다.

prepareVerifiedAcceptance(request, result, currentState, policy)는 파일 접근 전 현재 배정·중복·취소를 대조하고 파일까지 검사한 제안을 반환한다. 저장 전 CAS·원자적 저장은 호출자가 수행한다. 기존 prepareAcceptance와 prepare-acceptance는 계약 전용이다.

verify CLI는 status: verified, validation: artifact-content, 파일 검사와 수신을 함께 수행하는 CLI는 status: eligible, validation: delivery-and-artifact-content다. verification에는 요청·정책 해시, 참조·확인 바이트 수가 들어가며 본문·절대 루트는 반환하지 않는다. 참조 검증 실패는 종료 코드 1, JSON 인자 파일의 접근 실패는 3이다.

OS 읽기 성공은 업무 권한 부여가 아니다. 호출자의 허용 목록과 OS 접근이 모두 충족되어야 한다. revision 허용 대조는 Git 커밋의 내용 증명이 아니다. 호출자는 검사부터 소비·수신까지 변경되지 않는 스냅샷을 제공한다. 전후 변경 감지는 OS 샌드박스나 원자적 디렉터리 탐색을 대신하지 않는다.

## 호스트 실행

설정·제한은 [공통 실행 계약](../../code-agent/doc/worker-execution.md), 근거·판정·별도 오류는 [근거 리뷰 정책](review-policy.md)을 따른다. execute는 v2 요청만 받는다. 모델 검토 시 status: executed / validation: review-evidence, 입력 부족 시 status: needs-context / validation: review-readiness다. preflight는 버전 검사이며 인증·모델 성공을 보장하지 않는다.

실행 봉투는 schema: agent-review.execution, schemaVersion: 2이며 reviewPolicyVersion·origin·modelCalled·verification·execution·assessment·assessmentHash·result·acceptance: pending을 갖는다. 모델은 agent-review.assessment v1의 기준별 설명·인용·지적·질문을 반환하고 워커가 최종 판정을 계산한다. 입력 부족이면 execution은 null이며 모델을 호출하지 않는다. 호스트가 요청 연결과 resultId를 붙인 정식 result는 기존 v2를 유지한다. 최신 배정 수신 검사·CAS 저장·사용자 승인·기존 리뷰 게이트는 호출자가 수행한다.

기존 결과/수신 명령은 평가서 내용을 검사하지 않는다. 이전 실행 봉투 v1을 근거 검증 완료로 취급하지 않는다. 새 소비자는 prepareExecutionAcceptance로 실행 봉투 v2의 평가서·파생 payload/result·실행 기록을 재검사한다. 실행 기록의 inputHash는 verificationInputHash(request)로 계산한다. 이는 result.inputHash인 requestHash(request)와 다른 용도다.

## 실행 봉투 수신

prepare-dispatch <request.json> <policy.json>은 실제 파일을 검사하고 초기 delivery와 `promptBytes`를 반환한다. 호출자가 배정 시 한 번만 저장한다. `promptBytes`는 호스트 입력 JSON, 역할 지침과 출력 스키마의 UTF-8 바이트 합계다. 호출자는 배정 전에 호스트의 `maxPromptBytes`와 비교한다. 입력 검사만으로 질문을 만들 때는 null이다.

prepare-execution-acceptance <request.json> <execution.json> <delivery-state.json> <policy.json>은 봉투 v2의 평가서·원문·검증 자료·파생 결과·실행 ID·host metadata·현재 역할 지침의 promptHash/outputHash를 대조한다. CLI execute의 status/validation 표시 필드는 제거한 봉투를 입력한다. 반환은 status: eligible, validation: execution-evidence-delivery, expectedRevision/expectedStateHash/nextState, envelopeHash/result/assessment다. 영수증 resultHash는 실행 봉투 전체의 contentHash다. 기존 result-only 수신과 혼용하지 않는다.

code-agent가 직접 호출한 응답이라는 신뢰 경계를 유지한다. 봉투 자체는 실행 인증 서명이 아니다. 모델 없는 input-check는 준비 부족 평가와 완전히 일치해야 한다. needs-context도 수신할 수 있으나 게이트 완료가 아니다. 이전 봉투·취소·교체·중복·충돌과 수신 직전 파일 변경을 거부한다.
