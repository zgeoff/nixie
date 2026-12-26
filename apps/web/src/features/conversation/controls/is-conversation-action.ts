import type { ActionRecord } from '../../../system/activity/types.ts';
import { THREAD_SUBJECT_TYPE } from '../../../system/subjects/constants.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';

// Whether the conversation asked for the action, or a script that it started did. The last thread of a
// cause is the one that asked. An action of a task can be about the conversation too, such as one that
// read it, and a stop leaves its sends to go on.
export function isConversationAction(record: Pick<ActionRecord, 'cause'>): boolean {
  const asking = record.cause.findLast((subject) => subject.type === THREAD_SUBJECT_TYPE);

  return asking?.id === CONVERSATION_THREAD_ID;
}
