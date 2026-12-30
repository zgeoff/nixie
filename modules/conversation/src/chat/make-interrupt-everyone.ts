import type { OwnThreads } from '@heynixie/threads';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import type { createOrdinaryThreads } from '../ordinary/create-ordinary-threads.ts';
import type { ChatThread } from './operations/types.ts';

// Interrupts every agent in the conversation, each of which has an inbox of its own.
export function makeInterruptEveryone(
  interrupt: OwnThreads['interrupt'],
  ordinary: Pick<ReturnType<typeof createOrdinaryThreads>, 'readParticipants'> | undefined,
): ChatThread['interrupt'] {
  return async (wired, reason) => {
    const participants = await ordinary?.readParticipants(wired, CONVERSATION_THREAD_ID, 'current');

    const inboxIDs = new Set([
      CONVERSATION_THREAD_ID,
      ...(participants ?? []).map((participant) => participant.inboxID),
    ]);

    for (const inboxID of inboxIDs) {
      await interrupt(wired, inboxID, reason);
    }
  };
}
