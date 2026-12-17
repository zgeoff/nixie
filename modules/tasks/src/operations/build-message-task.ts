import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_TASKS, CONVERSATION_ID } from '../constants.ts';
import { messageTaskInput } from '../inputs/message-task-input.ts';
import { writeTaskMessage } from '../messages/write-task-message.ts';
import type { MessagePorts } from '../messages/write-task-message.ts';
import type { TasksScope } from '../types.ts';
import { readTaskFields } from './read-task-fields.ts';

export const messageSent = z.object({
  kind: z.literal('sent'),
  messageID: z.string(),
  hop: z.int(),
  woke: z.boolean(),
  hold: z.enum(['hop-limit', 'next-run']).nullable(),
});

export const messageRefusal = z.object({
  kind: z.enum(['self', 'not-found', 'ended', 'sender-ended']),
  sentence: z.string(),
});

// The main thread's message to a task.
export function buildMessageTask(
  ports: MessagePorts,
): Operation<
  TasksScope,
  z.infer<typeof messageTaskInput>,
  z.infer<typeof messageSent>,
  z.infer<typeof messageRefusal>
> {
  return {
    description:
      'Sends a message to a task by its ID, such as an answer to its question or a change to ' +
      'its brief. A running task reads it after its current turn, and by default wakes for it; ' +
      "set wake to false to leave it for its next turn. A job's task resting between runs reads " +
      'it in its next run. An ended task reads nothing, so start a new one instead. Messages ' +
      'passed back and forth without the owner are limited; past the limit, a task gets the ' +
      'message without a wake until the owner writes.',
    toolName: 'tasks_message',
    input: messageTaskInput,
    content: ['text'],
    output: messageSent,
    refusal: messageRefusal,
    impact: () => CHANGES_TASKS,
    describe: async (input, tx) => ({
      sentence: 'Message a task',
      fields: [
        ...(await readTaskFields(tx, input.to)),
        { label: 'Message', value: input.text, edit: { path: ['text'], kind: 'text' } },
      ],
    }),
    apply: async (tx, input) => {
      const sent = await writeTaskMessage(tx, ports, { ...input, from: CONVERSATION_ID });

      return sent.kind === 'refused'
        ? refuse({ kind: sent.reason, sentence: sent.sentence })
        : done(sent);
    },
  };
}
