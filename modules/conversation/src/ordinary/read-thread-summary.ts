import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { readCanonical } from './read-canonical.ts';
import { readParticipants } from './read-participants.ts';
import { schemas } from './schemas.ts';
import type { OrdinaryOptions } from './types.ts';

interface SummaryRow {
  readonly thread_id: string;
  readonly membership_version: number;
  readonly opening_id: string | null;
  readonly heartbeat_minutes: number | null;
  readonly title_event_id: string | null;
}

export async function readThreadSummary(
  tx: ReadTx<ChatScope>,
  row: SummaryRow,
  options: Pick<OrdinaryOptions, 'scrubText'>,
) {
  const [participants, title] = await Promise.all([
    readParticipants(tx, row.thread_id),
    readTitle(tx, row.title_event_id),
  ]);

  const words = title === null ? await readAutomaticTitle(tx, row.opening_id) : title;
  const fallback = row.thread_id === CONVERSATION_THREAD_ID ? 'Conversation' : 'Thread';

  return {
    threadID: row.thread_id,
    membershipVersion: row.membership_version,
    participants,
    subject: words === null ? fallback : options.scrubText(words).slice(0, 120),
    heartbeatMinutes: row.heartbeat_minutes,
    ...(title === null ? {} : { hasCustomTitle: true as const }),
  };
}

async function readTitle(tx: ReadTx<ChatScope>, eventID: string | null): Promise<string | null> {
  if (eventID === null) {
    return null;
  }

  const opened = await tx.readPayload(eventID);

  return opened.kind === 'present' ? schemas.threadTitle.parse(opened.payload['title']) : null;
}

async function readAutomaticTitle(
  tx: ReadTx<ChatScope>,
  openingID: string | null,
): Promise<string | null> {
  if (openingID === null) {
    return null;
  }

  const opening = await tx.db
    .selectFrom('conversation_messages')
    .selectAll()
    .where('message_id', '=', openingID)
    .executeTakeFirst();

  if (opening === undefined) {
    return null;
  }

  const [message] = await readCanonical(tx, [opening]);

  const firstLine = message?.words?.text?.split('\n').find((line) => line.trim() !== '');

  return firstLine?.trim() ?? null;
}
