import type { ReadTx } from '@heynixie/kernel';
import type { ChatScope, CreateConversationOptions } from '../chat/types.ts';
import { CONVERSATION_THREAD_ID } from '../constants.ts';
import { MAIN_MEMBERSHIP_ID } from './constants.ts';
import { modelSettingSchema } from './schema/model-setting-schema.ts';
import { readInboxRow } from './state/read-inbox-row.ts';
import type { ConversationInbox, InboxRow, ModelSetting } from './types.ts';

// What one runner thread of the conversation is for, or null for one it doesn't know.
export async function readConversationInbox(
  tx: ReadTx<ChatScope>,
  options: Pick<CreateConversationOptions, 'agentID'>,
  inboxID: string,
): Promise<ConversationInbox | null> {
  if (inboxID === CONVERSATION_THREAD_ID) {
    return {
      inboxID,
      threadID: inboxID,
      membershipID: MAIN_MEMBERSHIP_ID,
      assignmentID: null,
      agentID: options.agentID,
      kind: 'main',
      isFollowUp: false,
      isBlind: false,
      returnTo: null,
      report: null,
      model: await readModel(tx, MAIN_MEMBERSHIP_ID),
    };
  }

  const row = await readInboxRow(tx, inboxID);

  if (row === undefined) {
    return null;
  }

  return {
    inboxID,
    threadID: row.thread_id,
    membershipID: row.membership_id,
    assignmentID: row.assignment_id,
    agentID: options.agentID,
    kind: row.kind,
    isFollowUp: row.continues_inbox_id !== null,
    isBlind: row.is_blind === 1,
    returnTo: await readReturn(tx, row),
    report: row.report_thread_id === null ? null : { subject: row.report_thread_id },
    model: await readModel(tx, row.membership_id),
  };
}

async function readModel(
  tx: ReadTx<ChatScope>,
  membershipID: string,
): Promise<ModelSetting | null> {
  const row = await tx.db
    .selectFrom('conversation_memberships')
    .select('model')
    .where('membership_id', '=', membershipID)
    .executeTakeFirst();

  const stored = row?.model ?? null;

  return stored === null ? null : modelSettingSchema.parse(JSON.parse(stored));
}

async function readReturn(
  tx: ReadTx<ChatScope>,
  row: InboxRow,
): Promise<ConversationInbox['returnTo']> {
  const inboxID = row.return_inbox_id;

  if (inboxID === null) {
    return null;
  }

  const target = inboxID === CONVERSATION_THREAD_ID ? null : await readInboxRow(tx, inboxID);

  return { subject: target?.thread_id ?? inboxID, wake: row.return_wake === 1 };
}
