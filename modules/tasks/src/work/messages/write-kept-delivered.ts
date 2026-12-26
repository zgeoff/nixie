import type { SubjectRef, WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TasksScope } from '../../types.ts';
import { readTaskName } from '../state/read-task-name.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskItem, TaskParts } from '../types.ts';
import type { KeptMessage } from './read-kept-messages.ts';

interface KeptDelivery {
  readonly task: TaskItem;
  readonly threadID: string;
  readonly kept: readonly KeptMessage[];
}

// Gives a task's new start what others wrote since the last one, each from whoever wrote it. The start
// wakes the thread, so none of them does.
export async function writeKeptDelivered(
  tx: WriteTx<TasksScope>,
  parts: Pick<TaskParts, 'messages' | 'options'>,
  delivery: KeptDelivery,
): Promise<void> {
  for (const message of delivery.kept) {
    const words = message.words;

    if (words === null) {
      continue;
    }

    const sender =
      message.row.from_task_id === null ? null : await readTask(tx, message.row.from_task_id);

    const from =
      message.row.sent_by === 'user' && message.row.action_id !== null
        ? {
            action: {
              id: message.row.action_id,
              actor: { id: message.row.actor_id, label: '' },
              cause: [],
            },
          }
        : { thread: message.row.from_thread_id ?? parts.options.threadID };

    const shared = {
      key: `kept/${message.row.event_id}`,
      copies: [
        toTaskRef(delivery.task.task_id),
        ...(sender === null ? [] : [toTaskRef(sender.task_id)]),
      ],
      wake: false,
      from,
    };

    if (sender !== null) {
      await parts.messages.deliver(tx.wired, delivery.threadID, 'told', {
        ...shared,
        value: {
          name: await readTaskName(tx, sender),
          text: words.text,

          // A report between starts has no sending action.
          ...(message.row.action_id === null
            ? { taskID: toSubjectID(sender.task_id, TASK_SUBJECT_TYPE) }
            : {}),
        },
      });

      continue;
    }

    await parts.messages.deliver(tx.wired, delivery.threadID, 'text', {
      ...shared,
      value: { ...words },
    });
  }
}

function toTaskRef(taskID: string): SubjectRef {
  return { type: TASK_SUBJECT_TYPE, id: taskID };
}
