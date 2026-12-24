import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import type { z } from 'zod';
import { messageTaskInput } from '../../inputs/message-task-input.ts';
import type { TasksScope } from '../../types.ts';
import { readMessageImpact } from '../messages/read-message-impact.ts';
import { readMessageReceiver } from '../messages/read-message-receiver.ts';
import { writeTaskMessage } from '../messages/write-task-message.ts';
import type { TaskParts } from '../types.ts';
import { messageRefusal } from './message-refusal.ts';
import type { MessageRefusal } from './message-refusal.ts';
import { messageSent } from './message-sent.ts';
import type { MessageSent } from './message-sent.ts';
import { readNameFields } from './read-name-fields.ts';

// A message to a task from the conversation.
export function buildMessageTask(
  parts: TaskParts,
): Operation<TasksScope, z.infer<typeof messageTaskInput>, MessageSent, MessageRefusal> {
  return {
    description:
      "Sends a message to a task, and returns the message's ID. Use it to answer a task's question, ask it something or give an ongoing task more work. To change its brief, use tasks_change. A task at work reads the message during its turn, and an ongoing task that rests wakes for it. A task that starts fresh each time and does not work now reads it at its next start. One that has ended takes none, so create a new task instead. When you and a task have passed many messages with none from {{ owner.name }}, the next one arrives without waking it.",
    toolName: 'tasks_message',
    input: messageTaskInput,
    content: ['text'],
    output: messageSent,
    refusal: messageRefusal,
    describeRefusal: (refusal) => refusal.sentence,
    check: async (input, tx) => {
      const receiver = await readMessageReceiver(tx, parts, { from: null, to: input.to });

      return receiver.kind === 'refused' ? receiver : undefined;
    },
    impact: (input, tx) => readMessageImpact(tx, parts, input.to),
    describe: async (input, tx) => ({
      sentence: 'Message a task',
      fields: [
        ...(await readNameFields(tx, input.to)),
        { label: 'Message', value: input.text, edit: { path: ['text'], kind: 'text' } },
      ],
    }),
    apply: async (tx, input) => {
      const sent = await writeTaskMessage(tx, parts, {
        from: null,
        to: input.to,
        text: input.text,
        wake: input.wake !== false,
        asks: false,
      });

      return sent.kind === 'refused' ? refuse(sent.refusal) : done(sent);
    },
  };
}
