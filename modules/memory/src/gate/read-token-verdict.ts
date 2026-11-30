import { readEvidenceMessages } from '@heynixie/policy/action';
import { collectTypedPlaces, isTypedPlaceCovering } from '@heynixie/policy/place';
import { readOwnerMessagesBySequence } from '../owner/read-owner-messages-by-sequence';
import { collectTypedWordSegments } from '../typed/collect-typed-word-segments';
import type { MemoryContext } from '../types';
import { collectUnkeyedTokens } from './find-missing-token';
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

  const segments = messages.flatMap((message) => collectTypedWordSegments(message));
  const places = collectTypedPlaces(segments);

  const missing = collectUnkeyedTokens(request.text, segments.join('\n')).filter(
    (token) => !isTypedPlaceCovering(places, token.raw),
  );

  return missing.length === 0 ? 'pass' : 'fail';
}
