import type { WriteTx } from '@heynixie/kernel';
import type { ChatScope } from '../chat/types.ts';
import { ASSIGNMENT_SUBJECT, THREAD_KINDS } from './constants.ts';
import { readInboxRow } from './state/read-inbox-row.ts';

export interface ReplyWait {
  readonly waiterInboxID: string;
  readonly recipientInboxID: string;
}

// Ends one wait, or does nothing where there is none.
export async function writeWaitReleased(tx: WriteTx<ChatScope>, wait: ReplyWait): Promise<void> {
  const held = await tx.db
    .selectFrom('conversation_waits')
    .select('recipient_inbox_id')
    .where('waiter_inbox_id', '=', wait.waiterInboxID)
    .where('recipient_inbox_id', '=', wait.recipientInboxID)
    .executeTakeFirst();

  const waiter = held === undefined ? undefined : await readInboxRow(tx, wait.waiterInboxID);

  if (waiter === undefined) {
    return;
  }

  await tx.append({
    kind: THREAD_KINDS.waitReleased,
    subject: { type: ASSIGNMENT_SUBJECT, id: waiter.assignment_id },
    clear: { waiterInboxID: wait.waiterInboxID, recipientInboxID: wait.recipientInboxID },
  });
}
