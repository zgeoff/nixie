import type { InputOf } from '@heynixie/contract';
import { runRead } from '../../../system/act/run-read.ts';
import type { NixieClient } from '../../../system/types.ts';
import { conversationThreadID } from '../constants.ts';
import { collectQueuedSends } from './collect-queued-sends.ts';

// The conversation's sends that wait in the queue, of earlier turns too. Sends asked from the time on
// belong to a later turn, so they stay out.
export async function readQueuedSends(
  nixie: NixieClient,
  beforeMs?: number,
): Promise<InputOf<'conversation.stop'>['sends']> {
  const open = await runRead(nixie, 'kernel.activity', {
    about: { type: 'threads.thread', id: conversationThreadID },
    state: 'open',
    limit: 200,
  });

  return collectQueuedSends(open.records, beforeMs);
}
