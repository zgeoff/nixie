import type { ReadTx } from '@heynixie/kernel';
import type { OrdinaryRecordPlace, ReadRecord } from '@heynixie/threads';
import type { ChatScope } from '../chat/types.ts';
import { pickRecordSender } from './pick-record-sender.ts';
import { pickRecordSpeaker } from './pick-record-speaker.ts';
import type { HistoryQuery } from './read-history.ts';
import type { OrdinaryMessage, Participant } from './types.ts';

export interface EarlierShareReads {
  readonly readRecord: ReadRecord;
  readonly readHistory: (
    tx: ReadTx<ChatScope>,
    query: HistoryQuery,
  ) => Promise<readonly OrdinaryMessage[]>;
}

// The messages shared with a participant from before the thread kept its own. The thread has no message
// of its own that stands for one, so each has the place and the ID of its delivery.
export async function readEarlierSharePlaces(
  tx: ReadTx<ChatScope>,
  participant: Pick<Participant, 'threadID' | 'inboxID' | 'membershipID'>,
  reads: EarlierShareReads,
): Promise<readonly OrdinaryRecordPlace[]> {
  const threadID = participant.threadID;

  const shares = await tx.db
    .selectFrom('conversation_shares')
    .select('message_id')
    .where('membership_id', '=', participant.membershipID)
    .where('message_id', 'not in', (eb) =>
      eb.selectFrom('conversation_messages').select('message_id').where('thread_id', '=', threadID),
    )
    .execute();

  const places = await Promise.all(
    shares.map(async (share): Promise<readonly OrdinaryRecordPlace[]> => {
      const [delivery] = await reads.readRecord(tx.wired, participant.inboxID, {
        delivery: { sender: 'conversation', key: share.message_id },
        limit: 1,
      });

      const [message] = await reads.readHistory(tx, { threadID, messageID: share.message_id });

      if (delivery === undefined || message === undefined) {
        return [];
      }

      const isReply = message.author.kind === 'agent' && message.originThreadID === null;
      const sentBy = pickRecordSender(message);

      return [
        {
          kind: 'message',
          messageID: delivery.id,
          threadID,
          seq: delivery.seq,
          atMs: delivery.atMs,
          who: pickRecordSpeaker(message.author, isReply),
          ...(sentBy === null ? {} : { sentBy }),
        },
      ];
    }),
  );

  return places.flat();
}
