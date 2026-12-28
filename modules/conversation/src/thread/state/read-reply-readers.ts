import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope } from '../../chat/types.ts';
import type { InboxRow } from '../types.ts';
import { readMembershipID } from './read-membership-id.ts';
import { readThreadRow } from './read-thread-row.ts';

// Who reads what an inbox says: the thread's participants, and whoever asked for a check that does
// not report privately. A private report has no agent reader beyond the one who wrote it.
export async function readReplyReaders(
  tx: ReadTx<ChatScope>,
  inbox: InboxRow,
): Promise<readonly string[]> {
  const members = await tx.db
    .selectFrom('conversation_memberships')
    .select('membership_id')
    .where('thread_id', '=', inbox.thread_id)
    .execute();

  const participants = members.map((member) => member.membership_id);

  if (inbox.kind !== 'check' || inbox.report_thread_id !== null) {
    return participants;
  }

  const thread = await readThreadRow(tx, inbox.thread_id);

  const creator = thread?.creator_inbox_id ?? null;
  const creatorID = creator === null ? null : await readMembershipID(tx, creator);

  return creatorID === null ? participants : [...participants, creatorID];
}
