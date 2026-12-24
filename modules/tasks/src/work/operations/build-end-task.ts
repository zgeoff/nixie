import { done, refuse } from '@heynixie/kernel';
import type { Operation, SubjectRef } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_TASKS, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { messageTextField } from '../../inputs/message-text-field.ts';
import type { TasksScope } from '../../types.ts';
import { TASK_KINDS } from '../constants.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskItem } from '../types.ts';

const endTaskInput = z.strictObject({
  reason: messageTextField.describe(
    'Why the task is over. It reaches the conversation in place of a report.',
  ),
});

const endTaskOutput = z.object({ kind: z.literal('ending') });
const endTaskRefusal = z.object({ kind: z.literal('not-ongoing'), sentence: z.string() });

const NOT_ONGOING = {
  kind: 'not-ongoing',
  sentence: 'Only an ongoing task ends itself. Any other ends when its turn does.',
} as const;

// An ongoing task's own end. The end of the turn stops the wait, ends the thread and tells the
// conversation in one commit, so the turn keeps the result of this call.
export function buildEndTask(): Operation<
  TasksScope,
  z.infer<typeof endTaskInput>,
  z.infer<typeof endTaskOutput>,
  z.infer<typeof endTaskRefusal>
> {
  return {
    description:
      'Ends your own task for good once this turn is over: nothing starts it again, and it takes no more messages. Use it when the work your brief gave you is over. It works only for an ongoing task, because any other ends when its work does. To end only this run, end your turn instead.',
    toolName: 'tasks_end',
    input: endTaskInput,
    content: ['reason'],
    output: endTaskOutput,
    refusal: endTaskRefusal,
    describeRefusal: (refusal) => refusal.sentence,
    check: async (_input, tx) => {
      const taskID = findTaskID(tx.action.cause);
      const task = taskID === undefined ? null : await readTask(tx, taskID);

      return isEndable(task) ? undefined : { kind: 'refused', refusal: NOT_ONGOING };
    },
    impact: (_input, tx) => {
      const taskID = findTaskID(tx.action.cause);

      return {
        ...CHANGES_TASKS,
        uses: taskID === undefined ? [] : [{ type: TASK_SUBJECT_TYPE, id: taskID }],
      };
    },
    describe: (input) => ({
      sentence: 'End this task',
      fields: [{ label: 'Reason', value: input.reason }],
    }),
    apply: async (tx, input) => {
      const taskID = findTaskID(tx.action.cause);
      const task = taskID === undefined ? null : await readTask(tx, taskID);

      if (!isEndable(task)) {
        return refuse(NOT_ONGOING);
      }

      await tx.append({
        kind: TASK_KINDS.ending,
        subject: { type: TASK_SUBJECT_TYPE, id: task.task_id },
        payload: { reason: input.reason },
      });

      return done({ kind: 'ending' } as const);
    },
  };
}

function findTaskID(cause: readonly SubjectRef[]): string | undefined {
  return cause.find((subject) => subject.type === TASK_SUBJECT_TYPE)?.id;
}

function isEndable(task: TaskItem | null): task is TaskItem {
  return task?.state === 'open' && task.is_ongoing === 1;
}
