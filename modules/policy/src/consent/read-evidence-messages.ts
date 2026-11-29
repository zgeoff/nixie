import type { ConsentMessage, PolicyCall } from '../types';
import type { ConsentWindow } from './collect-consent-messages';
import { collectConsentMessages } from './collect-consent-messages';
import { collectConsentSequences } from './collect-consent-sequences';

// The one window of messages that the user may have typed a place in: the turn's message, plus the
// user's linked messages within the window's age. The consent check and the memory gate both read it.
export async function readEvidenceMessages(
  readOwnerMessages: (sequences: readonly number[]) => Promise<readonly ConsentMessage[]>,
  call: Pick<PolicyCall, 'turnMessageSequence' | 'onBehalfOf' | 'at'>,
  window: ConsentWindow,
): Promise<readonly ConsentMessage[]> {
  const sequences = collectConsentSequences(call);

  if (sequences.length === 0) {
    return [];
  }

  const read = await readOwnerMessages(sequences);

  return collectConsentMessages(call, read, window);
}
