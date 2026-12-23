import type { WriteTransaction } from '@heynixie/storage';
import { readEnvelopes } from '../log/read-envelope.ts';
import type { EventEnvelope } from '../types.ts';
import { REPLAY_PAGE } from './constants.ts';

// The next events of the kinds. One damaged record fails the page.
export function readReplayPage(
  tx: WriteTransaction,
  kinds: readonly string[],
  afterSeq: number,
): Promise<EventEnvelope[]> {
  return readEnvelopes(tx, { afterSeq, limit: REPLAY_PAGE, subject: null, kinds });
}
