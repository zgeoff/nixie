import { formatCallEnd } from './format-call-end.ts';
import type { AskedCall } from './types.ts';

// What became of a ring that is over, in a sentence. null is a call that nixie has no record of.
export function formatRingOver(
  asked: Pick<AskedCall, 'endedBy' | 'isHere' | 'wasLive'> | null,
): string {
  if (asked === null) {
    return 'This call is no longer ringing.';
  }

  return asked.endedBy === 'you' && asked.isHere && !asked.wasLive
    ? 'The call did not connect, and it has ended.'
    : formatCallEnd(asked.endedBy);
}
