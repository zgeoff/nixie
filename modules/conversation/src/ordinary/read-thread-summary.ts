import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { readCanonical } from './read-canonical.ts';
import { readParticipants } from './read-participants.ts';
import type { OrdinaryOptions } from './types.ts';

interface SummaryRow {
  readonly thread_id: string;
  readonly membership_version: number;
  readonly opening_id: string | null;
  readonly heartbeat_minutes: number | null;
}

export async function readThreadSummary(
  tx: ReadTx<ChatScope>,
  row: SummaryRow,
  options: Pick<OrdinaryOptions, 'scrubText'>,
) {
  const opening =
    row.opening_id === null
      ? undefined
      : await tx.db
          .selectFrom('conversation_messages')
          .selectAll()
          .where('message_id', '=', row.opening_id)
          .executeTakeFirst();

  const openings = opening === undefined ? [] : [opening];

  const [messages, participants] = await Promise.all([
    readCanonical(tx, openings),
    readParticipants(tx, row.thread_id),
  ]);

  const firstLine = messages[0]?.words?.text?.split('\n').find((line) => line.trim() !== '');

  // A thread that began without an opening message is the conversation from before threads.
  const fallback = row.opening_id === null ? 'Conversation' : 'Thread';

  const subject =
    firstLine === undefined ? fallback : options.scrubText(firstLine.trim()).slice(0, 120);

  return {
    threadID: row.thread_id,
    membershipVersion: row.membership_version,
    participants,
    subject,
    heartbeatMinutes: row.heartbeat_minutes,
  };
}
