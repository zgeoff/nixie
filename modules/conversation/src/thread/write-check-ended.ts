import type { WriteTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import type { ChatScope } from '../chat/types.ts';
import { ASSIGNMENT_SUBJECT, THREAD_KINDS } from './constants.ts';
import { readMessageText } from './state/read-message-text.ts';
import type { InboxRow, ThreadParts } from './types.ts';
import { writeOutcomeSent } from './write-outcome-sent.ts';
import { writePublication } from './write-publication.ts';
import { writeWaitReleased } from './write-wait-released.ts';

export interface CheckEnd {
  readonly state: 'finished' | 'failed' | 'stopped';

  // The final reply, or null for a silent end, a failure or a stop.
  readonly resultID: string | null;

  // The message that tells why it failed, and its words.
  readonly failure: { readonly messageID: string; readonly text: string } | null;

  // The inbox whose agent ended it, which hears nothing more of it.
  readonly enderInboxID: string | null;
}

// Gives a check its one outcome: its thread stops running, whoever asked or waits hears of it once,
// and a private report is published for the user alone.
export async function writeCheckEnded(
  tx: WriteTx<ChatScope>,
  parts: ThreadParts,
  inbox: InboxRow,
  end: CheckEnd,
): Promise<void> {
  await tx.append({
    kind: THREAD_KINDS.inboxChanged,
    subject: { type: ASSIGNMENT_SUBJECT, id: inbox.assignment_id },
    clear: { state: end.state, replyMessageID: end.resultID },
  });

  await match(end.state)
    .with('stopped', () => parts.chat.stop(tx.wired, inbox.inbox_id, { leave: 'ended' }))
    .with('finished', 'failed', () =>
      parts.chat.finish(tx.wired, inbox.inbox_id, { leave: 'ended' }),
    )
    .exhaustive();

  await writeReported(tx, inbox, end);
  await writeOutcomes(tx, parts, inbox, end);
}

async function writeReported(
  tx: WriteTx<ChatScope>,
  inbox: InboxRow,
  end: CheckEnd,
): Promise<void> {
  const messageID = end.resultID ?? end.failure?.messageID ?? null;
  const threadID = inbox.report_thread_id;

  if (messageID === null || threadID === null || threadID === inbox.thread_id) {
    return;
  }

  await writePublication(tx, {
    threadID,
    messageID,
    inboxID: inbox.inbox_id,
    senderInboxID: inbox.inbox_id,
    assignmentID: inbox.assignment_id,
    turnID: null,
    audience: 'user',
    readerIDs: [],
  });
}

// Whoever asked and whoever waits hear the outcome, each once.
async function writeOutcomes(
  tx: WriteTx<ChatScope>,
  parts: ThreadParts,
  inbox: InboxRow,
  end: CheckEnd,
): Promise<void> {
  const waits = await tx.db
    .selectFrom('conversation_waits')
    .selectAll()
    .where((eb) =>
      eb.or([
        eb('recipient_inbox_id', '=', inbox.inbox_id),
        eb('waiter_inbox_id', '=', inbox.inbox_id),
      ]),
    )
    .execute();

  const waiters = waits
    .filter((wait) => wait.recipient_inbox_id === inbox.inbox_id)
    .map((wait) => wait.waiter_inbox_id);

  const askers = inbox.return_inbox_id === null ? [] : [inbox.return_inbox_id];
  const recipients = [...new Set([...askers, ...waiters])].filter((id) => id !== end.enderInboxID);

  const said =
    end.resultID === null ? null : await readMessageText(tx, parts, inbox.inbox_id, end.resultID);

  for (const recipientInboxID of recipients) {
    await writeOutcomeSent(tx, parts, {
      inbox,
      recipientInboxID,
      state: end.state,
      messageID: end.resultID,
      text: said ?? end.failure?.text ?? null,
      wake:
        waiters.includes(recipientInboxID) || (end.state !== 'stopped' && inbox.return_wake === 1),
    });
  }

  for (const wait of waits) {
    await writeWaitReleased(tx, {
      waiterInboxID: wait.waiter_inbox_id,
      recipientInboxID: wait.recipient_inbox_id,
    });
  }
}
