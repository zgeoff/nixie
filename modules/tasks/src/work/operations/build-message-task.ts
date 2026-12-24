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
      'Sends a message to a task by its ID, such as an answer to its question, a change to its ' +
      'brief or more work for an ongoing task. A task that works reads it during its turn, and an ' +
      'ongoing one that rests wakes for it; set wake to false to leave it for its next turn. A ' +
      'task that starts fresh each time takes a message only while it works. An ended task reads ' +
      'nothing, so create a new one instead. Messages passed back and forth without ' +
      '{{ owner.name }} are limited; past the limit, a task gets the message without a wake.',
    toolName: 'tasks_message',
    input: messageTaskInput,
    content: ['text'],
    output: messageSent,
    refusal: messageRefusal,
    describeRefusal: (refusal) => refusal.sentence,
    check: async (input, tx) => {
      const receiver = await readMessageReceiver(tx, { from: null, to: input.to });

      return receiver.kind === 'refused' ? receiver : undefined;
    },
    impact: (input, tx) => readMessageImpact(tx, input.to),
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
      });

      return sent.kind === 'refused' ? refuse(sent.refusal) : done(sent);
    },
  };
}
