import type { InputOf } from '@heynixie/contract';
import type { NixieClient } from '../../../system/types.ts';
import { readThreadActions } from '../turns/read-thread-actions.ts';
import { collectQueuedSends } from './collect-queued-sends.ts';

// The conversation's sends that wait in the queue, of earlier turns too. Sends asked from the time on
// belong to a later turn, so they stay out.
export async function readQueuedSends(
  nixie: NixieClient,
  beforeMs?: number,
): Promise<InputOf<'conversation.stop'>['sends']> {
  const open = await readThreadActions(nixie, { state: 'open' });

  return collectQueuedSends(open, beforeMs);
}
