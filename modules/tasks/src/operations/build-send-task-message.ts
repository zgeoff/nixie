import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import type { z } from 'zod';
import { CHANGES_TASKS, CONVERSATION_ID, TASK_SUBJECT_TYPE } from '../constants.ts';
import { sendTaskMessageInput } from '../inputs/send-task-message-input.ts';
import { writeTaskMessage } from '../messages/write-task-message.ts';
import type { MessagePorts } from '../messages/write-task-message.ts';
import type { TasksScope } from '../types.ts';
import { messageRefusal, messageSent } from './build-message-task.ts';
import { readTaskFields } from './read-task-fields.ts';

// A task's message. The sender is the task its call's cause names, so one task never speaks as
// another, and a call with no task in its cause sends nothing.
export function buildSendTaskMessage(
  ports: MessagePorts,
): Operation<
  TasksScope,
  z.infer<typeof sendTaskMessageInput>,
  z.infer<typeof messageSent>,
  z.infer<typeof messageRefusal>
> {
  return {
    description:
      'Sends a message to another task by its ID, or to the main thread with to set to ' +
      'conversation. A running task reads it after its current turn, and by default wakes for it; ' +
      "set wake to false to leave it for the task's next turn. A task resting between runs of its " +
      'job reads it in its next run. Your final answer reaches the main thread anyway, so send a ' +
      'message only for what can not wait for it, such as a question. Messages passed back and ' +
      'forth without the owner are limited; past the limit, nixie keeps them from the main thread ' +
      'and wakes no task with them.',
    toolName: 'tasks_message',
    input: sendTaskMessageInput,
    content: ['text'],
    output: messageSent,
    refusal: messageRefusal,
    impact: () => CHANGES_TASKS,
    describe: async (input, tx) => ({
      sentence: input.to === CONVERSATION_ID ? 'Message the main thread' : 'Message a task',
      fields: [
        ...(input.to === CONVERSATION_ID ? [] : await readTaskFields(tx, input.to)),
        { label: 'Message', value: input.text, edit: { path: ['text'], kind: 'text' } },
      ],
    }),
    apply: async (tx, input) => {
      const from = tx.action.cause.find((subject) => subject.type === TASK_SUBJECT_TYPE)?.id;

      if (from === undefined) {
        return refuse({
          kind: 'sender-ended',
          sentence: 'Only a task sends with this tool, so nixie sent nothing.',
        } as const);
      }

      const sent = await writeTaskMessage(tx, ports, { ...input, from });

      return sent.kind === 'refused'
        ? refuse({ kind: sent.reason, sentence: sent.sentence })
        : done(sent);
    },
  };
}
