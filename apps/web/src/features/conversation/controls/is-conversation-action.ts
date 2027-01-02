import type { ActionRecord } from '../../../system/activity/types.ts';
import { THREAD_SUBJECT_TYPE } from '../../../system/subjects/constants.ts';
import type { InboxID } from '../../../system/types.ts';

// Whether an agent of the conversation, by its inbox, asked for the action, or a script that it started did. The last thread of a
// cause is the one that asked. An action of another thread can be about the conversation too, such as
// one that read it, and a stop leaves its sends to go on.
export function isConversationAction(
  record: Pick<ActionRecord, 'cause'>,
  inboxIDs: readonly InboxID[],
): boolean {
  const asking = record.cause.findLast((subject) => subject.type === THREAD_SUBJECT_TYPE);

  return asking !== undefined && inboxIDs.includes(asking.id);
}
