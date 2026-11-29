import type { QuoteEvidenceResult } from '../evidence/read-quote-evidence';
import { runMemoryChecker } from '../memory/run-memory-checker';
import type { MemoryContext } from '../types';
import { buildGateReview } from './build-gate-review';
import { buildGatedText } from './build-gated-text';
import type { ContentGateRequest, ContentGateResult } from './gate-context';
import { readTokenVerdict } from './read-token-verdict';

export async function runQuotedGate(
  context: Pick<MemoryContext, 'log' | 'gate'>,
  request: ContentGateRequest,
  found: QuoteEvidenceResult,
): Promise<ContentGateResult> {
  if (found.status === 'review') {
    return buildGateReview(found.reason, { checks: { quote: 'fail' } });
  }

  const tokens = await readTokenVerdict(context, {
    text: buildGatedText(request),
    typedEvidence: request.typedEvidence,
  });

  if (tokens === 'fail') {
    return buildGateReview('token_missing', {
      evidence: found.evidence,
      checks: { quote: 'pass', tokens: 'fail' },
    });
  }

  return runMemoryChecker(context, request, found);
}
