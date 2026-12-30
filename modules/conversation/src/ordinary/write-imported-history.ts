import type { WiredTx, WriteTx } from '@heynixie/kernel';
import type { NewThread } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import type { ChatScope } from '../chat/types.ts';
import { ORDINARY_KINDS } from './ordinary-projection.ts';
import { readParticipation } from './read-participation.ts';
import type { OrdinaryAuthor, Participant } from './types.ts';
import { writeThreadOpened } from './write-thread-opened.ts';

interface HistoricalEntry {
  readonly eventID: string;
  readonly seq: number;
  readonly atMs: number;
  readonly field: 'brief' | 'text';
  readonly author: OrdinaryAuthor;
  readonly originInboxID: string | null;
}

interface HistoryImport {
  readonly sourceKey: string;
  readonly titleEventID: string;
  readonly agentID: string;
  readonly model: string | null;
  readonly originalInboxID: string | null;
  readonly entries: readonly HistoricalEntry[];
}

export async function writeImportedHistory(
  tx: WriteTx<ChatScope>,
  input: HistoryImport,
  open: (wired: WiredTx, thread: NewThread) => Promise<void>,
  adopt: ((wired: WiredTx, thread: NewThread) => Promise<void>) | undefined,
): Promise<Participant> {
  const sourceKey = tx.fingerprint(input.sourceKey);

  const prior = await tx.db
    .selectFrom('conversation_history_imports')
    .innerJoin(
      'conversation_participants',
      'conversation_participants.membership_id',
      'conversation_history_imports.membership_id',
    )
    .select('inbox_id')
    .where('source_key', '=', sourceKey)
    .executeTakeFirst();

  if (prior !== undefined) {
    const participant = await readParticipation(tx, prior.inbox_id, 'historical');

    invariant(participant !== null, 'imported history must keep its original membership');

    return participant;
  }

  const originalID = input.originalInboxID;
  const openInbox = originalID === null ? open : adopt;

  invariant(openInbox !== undefined, 'supply the original inbox adoption port');

  const participant = await writeThreadOpened(
    tx,
    {
      agent: { agentID: input.agentID },
      model: input.model,
      ...(originalID === null ? {} : { originalID }),
    },
    openInbox,
  );

  await tx.append({
    kind: ORDINARY_KINDS.historyImported,
    subject: { type: 'conversation.thread', id: participant.threadID },
    clear: { sourceKey, titleEventID: input.titleEventID, membershipID: participant.membershipID },
  });

  for (const entry of input.entries) {
    await tx.append({
      kind: ORDINARY_KINDS.historyReferenced,
      subject: { type: 'conversation.message', id: entry.eventID },
      clear: {
        threadID: participant.threadID,
        receiptKey: tx.fingerprint(`history/${entry.eventID}`),
        atMs: entry.atMs,
        seq: entry.seq,
        historySource: { eventID: entry.eventID, field: entry.field },
        author: entry.author,
        originThreadID: entry.originInboxID,
        scheduleID: null,
        replyTo: null,
        turnID: null,
        sourceMessageID: null,
        recipientMembershipIDs: [],
      },
    });
  }

  return participant;
}
