import type { WriteTx } from '@heynixie/kernel';
import { TASK_SUBJECT_TYPE } from '../../constants.ts';
import { readEventWords } from '../../state/read-event-words.ts';
import { toSubjectID } from '../../to-subject-id.ts';
import type { TasksScope } from '../../types.ts';
import { readBriefStarter } from '../started/read-brief-starter.ts';
import { parseDefinitionWords } from '../state/parse-definition-words.ts';
import type { TaskItem, TaskParts } from '../types.ts';

interface BriefDelivery {
  readonly threadID: string;
  readonly wakes: boolean;
}

// The brief comes from the feature, so it starts a new count of messages between threads.
export async function writeBrief(
  tx: WriteTx<TasksScope>,
  parts: TaskParts,
  task: TaskItem,
  brief: BriefDelivery,
): Promise<void> {
  const words = await readEventWords(tx, task.definition_event_id, parseDefinitionWords);

  const text = words?.brief ?? '';

  const delivery = {
    key: 'brief',
    copies: [{ type: TASK_SUBJECT_TYPE, id: task.task_id }],
    wake: brief.wakes,
  };

  const starter = await readBriefStarter(tx, task, text);

  if (starter === null) {
    await parts.messages.deliver(tx.wired, brief.threadID, 'brief', {
      ...delivery,
      value: { text },
    });

    return;
  }

  // It names the starter by its ID, so a forget of the starter leaves this task its brief.
  await parts.messages.deliver(tx.wired, brief.threadID, 'startedBrief', {
    ...delivery,
    value: { starterID: toSubjectID(starter, TASK_SUBJECT_TYPE), text },
  });
}
