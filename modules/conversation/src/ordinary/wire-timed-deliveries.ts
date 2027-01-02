import type { TriggerNote } from '@heynixie/threads';
import type { ChatKit } from '../chat/types.ts';
import type { DeliverOrdinary, OrdinaryOptions } from './types.ts';
import { writeTriggerNote } from './write-trigger-note.ts';

export function wireTimedDeliveries(
  kit: ChatKit,
  deliver: DeliverOrdinary,
  readAgentName: OrdinaryOptions['readAgentName'],
) {
  return {
    readHasThread: kit.readPort(async (tx, threadID: string) => {
      const thread = await tx.db
        .selectFrom('conversation_threads')
        .select('thread_id')
        .where('thread_id', '=', threadID)
        .executeTakeFirst();

      return thread !== undefined;
    }),
    writeTriggerNote: kit.port((tx, note: TriggerNote) =>
      writeTriggerNote(tx, note, deliver, readAgentName),
    ),
  };
}
