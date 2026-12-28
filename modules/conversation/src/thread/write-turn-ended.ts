import type { ModelTurnEnd } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { ASSIGNMENT_SUBJECT, THREAD_KINDS } from './constants.ts';
import { pickCheckEnd } from './pick-check-end.ts';
import { readInboxRow } from './state/read-inbox-row.ts';
import { readReplyReaders } from './state/read-reply-readers.ts';
import type { InboxRow, ThreadParts } from './types.ts';
import { writeCheckEnded } from './write-check-ended.ts';
import { writePublication } from './write-publication.ts';
import { writeRepliesPublished } from './write-replies-published.ts';
import { writeTurnLinked } from './write-turn-linked.ts';

// What the end of a turn makes of a thread's inbox, in the commit that keeps the turn. failureID is
// the message that tells why the turn failed, or null.
export async function writeTurnEnded(
  tx: WriteTx<ChatScope>,
  parts: ThreadParts,
  end: ModelTurnEnd,
  failureID: string | null,
): Promise<void> {
  const inbox = await readInboxRow(tx, end.threadID);

  if (inbox === undefined) {
    return;
  }

  const replyID = await writeRepliesPublished(tx, parts, inbox, end.turnID);

  if (failureID !== null) {
    await writeFailurePublished(tx, inbox, { messageID: failureID, turnID: end.turnID });
  }

  await writeTurnLinked(tx, parts, inbox, end.turnID);

  await tx.append({
    kind: THREAD_KINDS.inboxChanged,
    subject: { type: ASSIGNMENT_SUBJECT, id: inbox.assignment_id },
    clear: { hasFinal: false },
  });

  if (inbox.kind !== 'check' || inbox.state !== 'open') {
    return;
  }

  const picked = await readCheckEnd(tx, parts, inbox, end.outcome);

  if (picked === 'goes-on') {
    return;
  }

  // A silent end, or an empty answer, leaves no reply. Words said on the way are never one.
  const isReplied = picked === 'finished' && !end.isSilent && inbox.has_final === 1;

  await writeCheckEnded(tx, parts, inbox, {
    state: picked,
    resultID: isReplied ? replyID : null,
    failure:
      failureID === null || end.failure === null
        ? null
        : { messageID: failureID, text: end.failure.text },
    enderInboxID: null,
  });
}

interface FailedTurn {
  readonly messageID: string;
  readonly turnID: string;
}

async function writeFailurePublished(
  tx: WriteTx<ChatScope>,
  inbox: InboxRow,
  failure: FailedTurn,
): Promise<void> {
  const readerIDs = await readReplyReaders(tx, inbox);

  await writePublication(tx, {
    threadID: inbox.thread_id,
    messageID: failure.messageID,
    inboxID: inbox.inbox_id,
    senderInboxID: inbox.inbox_id,
    assignmentID: inbox.assignment_id,
    turnID: failure.turnID,
    audience: 'user',
    readerIDs,
  });
}

async function readCheckEnd(
  tx: WriteTx<ChatScope>,
  parts: ThreadParts,
  inbox: InboxRow,
  outcome: ModelTurnEnd['outcome'],
): Promise<ReturnType<typeof pickCheckEnd>> {
  const questions = await tx.readOpenQuestions({
    type: ASSIGNMENT_SUBJECT,
    id: inbox.assignment_id,
  });

  const replyWaits = await tx.db
    .selectFrom('conversation_waits')
    .select('recipient_inbox_id')
    .where('waiter_inbox_id', '=', inbox.inbox_id)
    .execute();

  return pickCheckEnd({
    outcome,
    openQuestions: questions.length,
    unread: await parts.chat.readWaiting(tx.wired, inbox.inbox_id),
    waits: await parts.chat.countWaits(tx.wired, inbox.inbox_id),
    replyWaits: replyWaits.length,
  });
}
