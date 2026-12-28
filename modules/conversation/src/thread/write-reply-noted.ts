import type { ModelReply } from '@heynixie/agent';
import type { WriteTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { ASSIGNMENT_SUBJECT, THREAD_KINDS } from './constants.ts';
import { readInboxRow } from './state/read-inbox-row.ts';

// Whether the words a turn has just said end it, so a silent end or an empty answer leaves none.
export async function writeReplyNoted(tx: WriteTx<ChatScope>, reply: ModelReply): Promise<void> {
  const inbox = await readInboxRow(tx, reply.threadID);

  if (inbox !== undefined) {
    await tx.append({
      kind: THREAD_KINDS.inboxChanged,
      subject: { type: ASSIGNMENT_SUBJECT, id: inbox.assignment_id },
      clear: { hasFinal: reply.isFinal },
    });
  }
}
