# 책임과 연동

| 프로젝트 | 책임 |
|---|---|
| master-agent | 전체 목표·범위·프로젝트 배정·의존성·완료 |
| agent-planning | 요구 분석·설계·구현 및 테스트 계획 |
| code-agent | 프로젝트 절차·잠금·호스트·구현·테스트 실행·증거 |
| agent-review | 계획과 구현의 독립 검토·추가 근거 요청 |
| agent-knowledge | 출처·버전·상태가 있는 문서 검색 |

code-agent는 개인 설정의 agent-review CLI를 review worker로 호출해 구현 리뷰를, planning worker의 critic으로 호출해 계획 검토를 기존 게이트에 연결한다. master-agent 직접 호출은 아직 없다.

## 내부 역할

- `roles/plan-review.md`: 원문 요구와 계획·테스트 명세 대조.
- `roles/implementation-review.md`: 코드·테스트 단언·실행 증거 검토.

구현 리뷰 결과는 code-agent가 기존 F 지적 표로 변환하고 열린 지적·범위 밖 지적·교차 검증·사람 판단 게이트를 적용한다. 계획 critic은 현재 계획·배정 해시와 기준별 평가를 대조해 근거·차단/권고 지적·질문으로 수신한다. 계획 파일을 수정하거나 자동 승인하지 않는다.

## 상태와 권한

전체 목표 상태는 master-agent, 프로젝트 작업·승인 상태는 code-agent가 소유한다. 이 프로젝트는 요청의 산출물만 반환하며 승인·완료·단계 상태를 직접 변경하지 않는다.

validate·prepare-acceptance는 지정한 JSON만 읽는다. verify 명령과 prepare-verified-acceptance는 호출자의 정책에 허용된 실제 참조 파일도 읽는다. 파일·상태·권한은 쓰지 않으며 모델이나 외부 명령을 실행하지 않는다. 정책은 요청과 별도의 신뢰 입력이고 실제 워커의 도구·쓰기 권한 강제는 실행 호스트가 맡는다.

근거 검토와 실행 기록의 신뢰 경계는 [근거 리뷰 정책](review-policy.md)을 따른다. 기록 해시는 실제 테스트 수행의 인증이 아니며 현재 자료에 대한 연결 검사다.

호스트 실행과 한계는 [실행 계약](../../code-agent/doc/worker-execution.md)을 따른다. 제한된 옵션과 관찰 검사는 OS 격리 증명을 대신하지 않는다. 실행 성공은 최신 배정의 수신이나 승인과 다르다.

agent-knowledge 검색 결과는 근거로 취급한다. 실행 증거나 완료 판정으로 승격하지 않는다. 필수 정책은 고정 참조로 전달하고 보충 자료를 검색한다.

## 구현 상태와 후속 순서

구현된 것은 역할 지침, v1/v2 계약, 공통 binding 변환, 배정·중복·취소·경합 검사와 실제 참조 파일 검증이다. code-agent/packages/worker-contracts의 공통 파일 검증기를 사용한다. 수신 상태·접근 정책·고정 스냅샷은 호출자가 소유한다. 독립 worker-runtime이 Codex·Claude 호출과 관찰 기록을 제공한다. execute는 검증한 UTF-8 바이트를 줄 자료로 전달한다. 리뷰 정책 v1이 필수 입력·현재 실행 기록·기준별 원문 인용을 검사하고 상태를 계산한다. 필수 근거가 없으면 모델을 호출하지 않고 질문을 반환한다. 구현 리뷰는 [외부 리뷰 연결](../../code-agent/doc/review-worker.md), 계획 critic은 [외부 계획 워커](../../code-agent/doc/planning-worker.md)를 따른다. 운영 업무의 품질 평가는 후속 작업이다.

[실제 모델 예제](../examples/execution/README.md)에서 Claude Sonnet이 합성 주문 취소 구현에서 소유자 검사 누락을 지적하고 수정 뒤 같은 기준을 다시 검토했다. master-agent의 격리된 할인 예제도 사후 대조했다. 계획 초안과 커밋된 구현·테스트·독립 검사 기록을 대조했다. 이 검사는 운영 배정이나 승인을 변경하지 않는다. 대표 업무 전반에 대한 검증은 남아 있어 `liveQualityValidated`는 false다.

1. 실제 업무의 대표 사례와 다른 호스트에서 품질을 검증한다.
2. 선택 워커의 기본 담당 전환 여부를 결정하고 기존 승인·입력 해시·검증 조건을 유지한 전체 흐름을 검증한다.
3. 역할별 지식 검색·도구 정책·master 관측을 연결한다.
4. 기존 역할과 비교하여 요구 누락·재작업·실행 시간·모델 비용을 측정한다.

배정 식별자·해시 매핑은 [공통 인계 계약](../../code-agent/doc/worker-handoff.md)에 정의했다. 구현 리뷰의 기존 표 변환과 계획 critic의 지적·질문 변환, 잠금 수신·영속 저장·게이트 연결은 code-agent가 소유한다. [critic 검증](../../code-agent/doc/reviews/2026-12-02-planning-critic-validation.md)은 합성 호스트와 실제 CLI 범위에 한정한다. 내부 JSON과 새 워커 JSON은 직접 호환하지 않는다.
