import { verifyAssessment } from '../../dist/src/index.js';
import { loadExample } from './load.mjs';
try {
  const { request, assessment, policy } = loadExample(process.argv[2] ?? 'plan');
  const result = verifyAssessment(request, assessment, policy);
  process.stdout.write(JSON.stringify({ status: 'verified', validation: 'review-evidence', ...result }) + '\n');
} catch (error) {
  process.stdout.write(JSON.stringify({ status: 'error', code: error.code ?? 'invalid-input' }) + '\n');
  process.exitCode = 1;
}
