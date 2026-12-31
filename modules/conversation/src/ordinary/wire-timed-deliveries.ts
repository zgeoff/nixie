import type { TriggerNote } from '@heynixie/threads';
import type { ChatKit } from '../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { readReceipt } from './read-receipt.ts';
import type { DeliverOrdinary, OrdinaryOptions } from './types.ts';
import { writeMessage } from './write-message.ts';
import { writeTriggerNote } from './write-trigger-note.ts';

interface TimedNotice {
  readonly key: string;
  readonly text: string;
  readonly scheduleID?: string;
}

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
    writeTimedNotice: kit.port(async (tx, notice: TimedNotice) => {
      if ((await readReceipt(tx, notice.key)) !== null) {
        return;
      }

      await writeMessage(
        tx,
        {
          ...notice,
          threadID: CONVERSATION_THREAD_ID,
          author: { kind: 'feature', feature: 'conversation' },
          words: { text: notice.text },
          recipients: [],
          isUserOnly: true,
        },
        deliver,
      );
    }),
    writeTriggerNote: kit.port((tx, note: TriggerNote) =>
      writeTriggerNote(tx, note, deliver, readAgentName),
    ),
  };
}
