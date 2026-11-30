import { contentHash } from '@code-agent/worker-contracts';
import type { captureContext } from '@code-agent/worker-runtime';
import { validateRequest, type ReviewRequestV2 } from './contracts.js';
import { AssessmentSchema, VerificationRecordSchema, ReviewError, type Assessment, type Citation, type VerificationRecord } from './review-schema.js';

export type ReviewDocument = ReturnType<typeof captureContext>['documents'][number];
type Check = VerificationRecord['checks'][number] & { artifactId: string };
export interface ReviewContext {
  request: ReviewRequestV2;
  documents: ReviewDocument[];
  checks: Check[];
  gaps: { question: string; reason: string }[];
}
const distinct = (values: string[]) => new Set(values).size === values.length;
function fail(code: ConstructorParameters<typeof ReviewError>[0]): never { throw new ReviewError(code); }
export const documentLines = (text: string) => text.split(/\r\n|\n|\r/);
const minimumKinds = {
  plan: [['request', 'requirements'], ['plan'], ['test-spec']],
  implementation: [['request', 'requirements'], ['plan'], ['code', 'diff'], ['verification']],
};
/** 실행 기록 자체를 제외한 요청 전체를 묶어 해시 순환 없이 기준·입력 변경을 감지한다. */
export function verificationInputHash(input: unknown): string {
  const request = validateRequest(input);
  if (request.schemaVersion !== 2) fail('review-input-invalid');
  return contentHash({ ...request, artifacts: request.artifacts.filter(artifact => artifact.kind !== 'verification') });
}
/** 호출자가 파일 검사와 같은 읽기에서 캡처한 자료만 받는다. 여기서는 파일을 다시 열지 않는다. */
export function reviewContext(request: ReviewRequestV2, documents: ReviewDocument[]): ReviewContext {
  if (request.criteria.length > 256 || request.artifacts.length > 256 ||
      [...request.criteria, ...request.artifacts].some(item => item.id.length > 200)) fail('review-input-invalid');
  if (documents.length !== request.artifacts.length || !distinct(documents.map(document => document.id))) fail('review-input-invalid');
  for (const artifact of request.artifacts) {
    const document = documents.find(document => document.id === artifact.id);
    if (!document || Object.entries(artifact).some(([key, value]) => document[key as keyof ReviewDocument] !== value)) fail('review-input-invalid');
  }
  const gaps: ReviewContext['gaps'] = [];
  for (const kinds of minimumKinds[request.kind]) {
    if (!documents.some(document => kinds.includes(document.kind) && document.text.trim())) {
      gaps.push({ question: kinds.join('/') + ' 자료를 제공해 주세요.', reason: '이 리뷰 단계의 필수 입력 종류가 없습니다.' });
    }
  }
  const criteria = new Set(request.criteria.map(criterion => criterion.id));
  const checks: Check[] = [];
  if (request.kind === 'implementation') {
    const expectedInputHash = verificationInputHash(request);
    for (const document of documents.filter(document => document.kind === 'verification')) {
      let record: VerificationRecord | undefined;
      try { record = VerificationRecordSchema.parse(JSON.parse(document.text)); } catch { /* 자료 부족으로 반환한다. */ }
      if (!record || record.subjectHash !== request.subjectHash || record.inputHash !== expectedInputHash ||
          !distinct(record.checks.map(check => check.id)) ||
          record.checks.some(check => !distinct(check.criterionIds) || check.criterionIds.some(id => !criteria.has(id)))) {
        gaps.push({ question: document.id + '의 현재 대상에 연결된 실행 기록을 제공해 주세요.',
          reason: '실행 기록의 형식·대상 해시·기준 참조를 확인할 수 없습니다.' });
        continue;
      }
      checks.push(...record.checks.map(check => ({ ...check, artifactId: document.id })));
    }
    if (checks.length > 256) fail('review-input-invalid');
    for (const criterion of request.criteria) {
      const relevant = checks.filter(check => check.criterionIds.includes(criterion.id));
      if (!relevant.length || relevant.some(check => check.status === 'NOT_RUN' || check.status === 'SKIP')) {
        gaps.push({ question: criterion.id + '의 실행 결과를 제공해 주세요.',
          reason: '연결된 실행 기록이 없거나 미실행·생략 항목이 남아 있습니다.' });
      }
    }
  }
  if (gaps.length > 256) fail('review-input-invalid');
  return { request, documents, checks, gaps };
}
function checkFor(context: ReviewContext, citation: Extract<Citation, { type: 'verification' }>) {
  const check = context.checks.find(check => check.artifactId === citation.artifactId && check.id === citation.checkId);
  if (!check) fail('review-evidence-mismatch');
  return check;
}
function validateCitations(context: ReviewContext, citations: Citation[], criterionIds: string[]) {
  if (!distinct(citations.map(citation => contentHash(citation)))) fail('review-reference-invalid');
  for (const citation of citations) {
    const document = context.documents.find(document => document.id === citation.artifactId);
    if (!document) fail('review-reference-invalid');
    if (citation.type === 'verification') {
      const check = checkFor(context, citation);
      if (!criterionIds.some(id => check.criterionIds.includes(id))) fail('review-reference-invalid');
    } else {
      const lines = documentLines(document.text);
      if (citation.endLine < citation.startLine || citation.endLine > lines.length ||
          citation.endLine - citation.startLine >= 80 ||
          lines.slice(citation.startLine - 1, citation.endLine).join('\n') !== citation.quote) fail('review-evidence-mismatch');
    }
  }
}
function requireKinds(context: ReviewContext, citations: Citation[], kinds: string[][]) {
  const actual = citations.map(citation => context.documents.find(document => document.id === citation.artifactId)!.kind);
  if (kinds.some(group => !group.some(kind => actual.includes(kind as ReviewDocument['kind'])))) fail('review-verdict-conflict');
}
/** 입력 누락은 검토 성공으로 만들지 않는다. 확인 가능한 실패 기록은 대기 결과에도 보존한다. */
export function readinessAssessment(context: ReviewContext): Assessment {
  const allCriteria = context.request.criteria.map(criterion => criterion.id);
  return AssessmentSchema.parse({
    schema: 'agent-review.assessment', schemaVersion: 1,
    criteria: allCriteria.map(criterionId => ({ criterionId, outcome: 'needs-context',
      explanation: '필수 입력과 실행 증거가 준비되지 않아 모델 검토를 시작하지 않았습니다.', evidence: [] })),
    findings: context.checks.filter(check => check.status === 'FAIL').map((check, index) => ({
      id: 'input-failure-' + (index + 1), severity: 'blocking', criterionIds: check.criterionIds,
      description: '제공된 실행 기록이 실패를 보고합니다: ' + check.id,
      impact: check.summary, recommendation: '실패 원인을 확인하고 현재 대상의 새 실행 증거를 제공하세요.',
      evidence: [{ type: 'verification', artifactId: check.artifactId, checkId: check.id }],
    })),
    questions: context.gaps.map((gap, index) => ({ id: 'input-question-' + (index + 1), criterionIds: allCriteria, ...gap })),
  });
}
/** 인용의 실제 내용과 기준별 모순을 검사한다. 의미적 정확성이나 테스트 실행을 증명하지 않는다. */
export function evaluateAssessment(context: ReviewContext, value: unknown) {
  const parsed = AssessmentSchema.safeParse(value);
  if (!parsed.success) fail('review-assessment-invalid');
  const assessment = parsed.data;
  const known = new Set(context.request.criteria.map(criterion => criterion.id));
  if (assessment.criteria.length !== known.size || !distinct(assessment.criteria.map(row => row.criterionId)) ||
      assessment.criteria.some(row => !known.has(row.criterionId)) ||
      !distinct(assessment.findings.map(finding => finding.id)) || !distinct(assessment.questions.map(question => question.id))) {
    fail('review-reference-invalid');
  }
  for (const item of [...assessment.findings, ...assessment.questions]) {
    if (!distinct(item.criterionIds) || item.criterionIds.some(id => !known.has(id))) fail('review-reference-invalid');
  }
  if (context.gaps.length) {
    if (contentHash(assessment) !== contentHash(readinessAssessment(context))) fail('review-verdict-conflict');
  }
  for (const finding of assessment.findings) {
    validateCitations(context, finding.evidence, finding.criterionIds);
    requireKinds(context, finding.evidence, [context.request.kind === 'plan' ? ['plan', 'test-spec'] : ['code', 'diff', 'verification']]);
  }
  for (const row of assessment.criteria) {
    validateCitations(context, row.evidence, [row.criterionId]);
    const findings = assessment.findings.filter(finding => finding.criterionIds.includes(row.criterionId));
    const questions = assessment.questions.filter(question => question.criterionIds.includes(row.criterionId));
    if (row.outcome === 'needs-context') {
      if (!questions.length) fail('review-verdict-conflict');
    } else {
      if (questions.length || !row.evidence.length || (row.outcome === 'issue') !== (findings.length > 0)) fail('review-verdict-conflict');
      if (row.outcome === 'no-issue') {
        requireKinds(context, row.evidence, minimumKinds[context.request.kind]);
        if (context.request.kind === 'implementation' && !row.evidence.some(citation => citation.type === 'verification' &&
            checkFor(context, citation).status === 'PASS' && checkFor(context, citation).criterionIds.includes(row.criterionId))) {
          fail('review-verdict-conflict');
        }
      }
    }
    for (const check of context.checks.filter(check => check.status === 'FAIL' && check.criterionIds.includes(row.criterionId))) {
      if (row.outcome === 'no-issue' || !findings.some(finding => finding.severity === 'blocking' && finding.evidence.some(citation =>
        citation.type === 'verification' && citation.artifactId === check.artifactId && citation.checkId === check.id))) fail('review-verdict-conflict');
    }
  }
  const status = assessment.criteria.some(row => row.outcome === 'needs-context') ? 'needs-context'
    : assessment.findings.length ? 'changes-requested' : 'no-findings';
  return {
    assessment, assessmentHash: contentHash(assessment),
    payload: {
      status,
      checkedCriteria: context.request.criteria.filter(criterion =>
        assessment.criteria.find(row => row.criterionId === criterion.id)!.outcome !== 'needs-context').map(criterion => criterion.id),
      findings: assessment.findings.map(finding => ({
        id: finding.id, severity: finding.severity, criterionIds: finding.criterionIds,
        artifactIds: [...new Set(finding.evidence.map(citation => citation.artifactId))],
        description: finding.description + '\n영향: ' + finding.impact + '\n수정 방향: ' + finding.recommendation,
      })),
      questions: assessment.questions.map(({ criterionIds: _criteria, ...question }) => question),
    },
  };
}
