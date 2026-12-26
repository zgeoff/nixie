import type { ActionRecord } from '../../system/activity/types.ts';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { MESSAGE_OPERATION, TASK_SUBJECT_TYPE, THREAD_SUBJECT_TYPE } from './constants.ts';
import type { SentMessage } from './types.ts';

// Each message that the assistant sent to a task from the conversation, from nixie's record of its
// actions. A forget of the task or of the message takes the words of the record, so one that lost them
// is left out.
export function collectSentMessages(records: readonly ActionRecord[]): readonly SentMessage[] {
  return records.flatMap((record) => {
    const sources = record.sources === 'untraced' ? [] : record.sources;
    const taskID = sources.find((source) => source.type === TASK_SUBJECT_TYPE)?.id;
    const field = record.summary?.fields.find((shown) => shown.label === 'Task');

    if (
      record.operation !== MESSAGE_OPERATION ||
      record.result !== 'done' ||
      !record.cause.some(
        (subject) => subject.type === THREAD_SUBJECT_TYPE && subject.id === CONVERSATION_THREAD_ID,
      ) ||
      taskID === undefined ||
      field === undefined
    ) {
      return [];
    }

    // A message that waits for the task's next start is on no thread yet.
    const messageID = sources.find((source) => source.type === 'threads.message')?.id ?? null;

    // The message went in the write that made the last check, which can come long after the call when
    // a card waited for you.
    const sentAtMs = record.rulings.at(-1)?.atMs ?? record.atMs;

    return [
      {
        actionID: record.id,
        atMs: record.atMs,
        taskID,
        taskName: field.value,
        sentAtMs,
        messageID,
        threadID:
          sources.find(
            (source) =>
              source.type === THREAD_SUBJECT_TYPE &&
              (source.id === `tasks/${taskID}` || source.id.startsWith(`tasks/${taskID}/`)),
          )?.id ?? null,
      },
    ];
  });
}
