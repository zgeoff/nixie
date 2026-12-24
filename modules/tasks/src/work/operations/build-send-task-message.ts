import { done, refuse } from '@heynixie/kernel';
import type { ActionOrigin, Operation, ReadTx } from '@heynixie/kernel';
import type { z } from 'zod';
import { CONVERSATION_ID, TASK_SUBJECT_TYPE } from '../../constants.ts';
import { sendTaskMessageInput } from '../../inputs/send-task-message-input.ts';
import type { TaskItemRow, TasksScope } from '../../types.ts';
import { readMessageImpact } from '../messages/read-message-impact.ts';
import { readMessageReceiver } from '../messages/read-message-receiver.ts';
import { writeTaskMessage } from '../messages/write-task-message.ts';
import { readTask } from '../state/read-task.ts';
import type { TaskParts } from '../types.ts';
import { messageRefusal } from './message-refusal.ts';
import type { MessageRefusal } from './message-refusal.ts';
import { messageSent } from './message-sent.ts';
import type { MessageSent } from './message-sent.ts';
import { readNameFields } from './read-name-fields.ts';

// A task's message. The sender is the task that the call's cause names, so no task speaks as
// another, and a call with no task in its cause sends nothing.
export function buildSendTaskMessage(
  parts: TaskParts,
): Operation<TasksScope, z.infer<typeof sendTaskMessageInput>, MessageSent, MessageRefusal> {
  return {
    description:
      'Sends a message to another task by its ID, or to the conversation with to set to ' +
      'conversation. The receiver reads it during its turn, or wakes for it; set wake to false to ' +
      'leave it for its next turn. A task that starts fresh each time takes a message only while ' +
      'it works. Your final answer reaches the conversation anyway, so send a message only for ' +
      'what can not wait for it, such as a question. Messages passed back and forth without ' +
      '{{ owner.name }} are limited; past the limit, a message wakes nobody.',
    toolName: 'tasks_message',
    input: sendTaskMessageInput,
    content: ['text'],
    output: messageSent,
    refusal: messageRefusal,
    describeRefusal: (refusal) => refusal.sentence,
    check: async (input, tx) => {
      const sender = await readSender(tx, tx.action);

      if (sender.kind === 'refused') {
        return sender;
      }

      const receiver = await readMessageReceiver(tx, { from: sender.task, to: input.to });

      return receiver.kind === 'refused' ? receiver : undefined;
    },
    impact: (input, tx) => readMessageImpact(tx, input.to),
    describe: async (input, tx) => ({
      sentence: input.to === CONVERSATION_ID ? 'Message the conversation' : 'Message a task',
      fields: [
        ...(input.to === CONVERSATION_ID ? [] : await readNameFields(tx, input.to)),
        { label: 'Message', value: input.text, edit: { path: ['text'], kind: 'text' } },
      ],
    }),
    apply: async (tx, input) => {
      const sender = await readSender(tx, tx.action);

      if (sender.kind === 'refused') {
        return sender;
      }

      const sent = await writeTaskMessage(tx, parts, {
        from: sender.task,
        to: input.to,
        text: input.text,
        wake: input.wake !== false,
      });

      return sent.kind === 'refused' ? refuse(sent.refusal) : done(sent);
    },
  };
}

type Sender =
  | { readonly kind: 'found'; readonly task: TaskItemRow }
  | { readonly kind: 'refused'; readonly refusal: MessageRefusal };

async function readSender(
  tx: ReadTx<TasksScope>,
  action: Pick<ActionOrigin, 'cause'>,
): Promise<Sender> {
  const taskID = action.cause.find((subject) => subject.type === TASK_SUBJECT_TYPE)?.id;
  const task = taskID === undefined ? null : await readTask(tx, taskID);

  return task?.state === 'open'
    ? { kind: 'found', task }
    : refuse({
        kind: 'sender-ended',
        sentence: 'Only a task that has not ended sends with this tool, so nixie sent nothing.',
      });
}
