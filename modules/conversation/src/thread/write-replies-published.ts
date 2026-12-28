import type { WriteTx } from '@heynixie/kernel';
import type { RecordedMessage } from '@heynixie/threads';
import type { ChatScope } from '../chat/types.ts';
import { ASSIGNMENT_SUBJECT, THREAD_KINDS } from './constants.ts';
import { readReplyReaders } from './state/read-reply-readers.ts';
import type { InboxRow, ThreadParts } from './types.ts';
import { writePublication } from './write-publication.ts';

// Publishes what the inbox said since the history last looked, and returns its newest reply.
export async function writeRepliesPublished(
  tx: WriteTx<ChatScope>,
  parts: Pick<ThreadParts, 'chat'>,
  inbox: InboxRow,
  turnID: string,
): Promise<string | null> {
  const said = await readSince(tx, parts, inbox);

  const last = said.at(-1);

  if (last === undefined) {
    return inbox.reply_message_id;
  }

  const replies = said.filter(
    (message) => message.from.kind === 'thread' && message.from.threadID === inbox.inbox_id,
  );

  const readerIDs = await readReplyReaders(tx, inbox);

  for (const reply of replies) {
    await writePublication(tx, {
      threadID: inbox.thread_id,
      messageID: reply.id,
      inboxID: inbox.inbox_id,
      senderInboxID: inbox.inbox_id,
      assignmentID: inbox.assignment_id,
      turnID,
      audience: 'members',
      readerIDs,
    });
  }

  const newest = replies.at(-1)?.id ?? inbox.reply_message_id;

  await tx.append({
    kind: THREAD_KINDS.inboxChanged,
    subject: { type: ASSIGNMENT_SUBJECT, id: inbox.assignment_id },
    clear: { linkedSeq: last.seq, replyMessageID: newest },
  });

  return newest;
}

const PAGE = 100;

async function readSince(
  tx: WriteTx<ChatScope>,
  parts: Pick<ThreadParts, 'chat'>,
  inbox: InboxRow,
): Promise<readonly RecordedMessage[]> {
  const messages: RecordedMessage[] = [];
  let fromSeq = inbox.linked_seq + 1;

  for (;;) {
    const page = await parts.chat.readRecord(tx.wired, inbox.inbox_id, { fromSeq, limit: PAGE });

    const last = page.at(-1);

    messages.push(...page);

    if (last === undefined || page.length < PAGE) {
      return messages;
    }

    fromSeq = last.seq + 1;
  }
}
