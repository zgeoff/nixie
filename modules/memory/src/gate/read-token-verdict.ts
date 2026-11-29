import { collectTypedPlaces, isTypedPlaceCovering, readEvidenceMessages } from '@heynixie/policy';
import { readOwnerMessagesBySequence } from '../owner/read-owner-messages-by-sequence';
import { collectTypedSegments } from '../typed/collect-typed-segments';
import type { MemoryContext } from '../types';
import { collectMissingTokens } from './find-missing-token';
import type { ContentGateRequest } from './gate-context';

// Passes when each destination in the text lies in a place that the user typed within the consent
// window: the turn's message and the linked messages that are young enough. Without a turn, nothing
// counts as typed.
export async function readTokenVerdict(
  context: Pick<MemoryContext, 'log' | 'gate'>,
  request: Pick<ContentGateRequest, 'text' | 'typedEvidence'>,
): Promise<'pass' | 'fail'> {
  const messages = await readEvidenceMessages(
    (sequences) => readOwnerMessagesBySequence(context.log, sequences),
    {
      turnMessageSequence: request.typedEvidence?.turnMessageSequence ?? null,
      onBehalfOf: request.typedEvidence?.onBehalfOf ?? [],
      at: context.gate.clock.now(),
    },
    { linkMaxAgeMs: context.gate.limits.linkMaxAgeMs },
  );

  const segments = messages.flatMap((message) => collectTypedSegments(message));
  const places = collectTypedPlaces(segments);

  const missing = collectMissingTokens(request.text, segments.join('\n')).filter(
    (token) => !isTypedPlaceCovering(places, token.raw),
  );

  return missing.length === 0 ? 'pass' : 'fail';
}
