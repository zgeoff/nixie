import type { ModelThreads } from '@heynixie/agent';
import type { ReadTx } from '@heynixie/kernel';
import { CONVERSATION_THREAD_ID } from '../../constants.ts';
import { readParticipants } from '../../ordinary/read-participants.ts';
import type { ChatScope } from '../types.ts';

// When the user last wrote to any agent that ever took part in the conversation, or null for never.
export async function readLastUserMessageAtMs(
  tx: ReadTx<ChatScope>,
  readRecord: ModelThreads['readRecord'],
): Promise<number | null> {
  const members = await readParticipants(tx, CONVERSATION_THREAD_ID, 'historical');

  const inboxIDs = new Set([CONVERSATION_THREAD_ID, ...members.map((member) => member.inboxID)]);

  const newest = await Promise.all(
    [...inboxIDs].map((inboxID) =>
      readRecord(tx.wired, inboxID, { isNewest: true, isFromUser: true, limit: 1 }),
    ),
  );

  const times = newest.flat().map((message) => message.atMs);

  return times.length === 0 ? null : Math.max(...times);
}
