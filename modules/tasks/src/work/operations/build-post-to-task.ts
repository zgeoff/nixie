import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import type { z } from 'zod';
import { CHANGES_TASKS } from '../../constants.ts';
import { postToTaskInput } from '../../inputs/post-to-task-input.ts';
import type { TasksScope } from '../../types.ts';
import { writeTaskMessage } from '../messages/write-task-message.ts';
import type { TaskParts } from '../types.ts';
import { messageRefusal } from './message-refusal.ts';
import type { MessageRefusal } from './message-refusal.ts';
import { messageSent } from './message-sent.ts';
import type { MessageSent } from './message-sent.ts';
import { readNameFields } from './read-name-fields.ts';

// A message to a task from the user, with the zone that only the user's own client knows. No model
// holds it, and it keeps the tool name that the assistant reads in the record of what was done.
export function buildPostToTask(
  parts: TaskParts,
): Operation<TasksScope, z.infer<typeof postToTaskInput>, MessageSent, MessageRefusal> {
  return {
    description: 'Posts a message to a task.',
    toolName: 'tasks_message',
    input: postToTaskInput,
    content: ['text'],
    output: messageSent,
    refusal: messageRefusal,
    describeRefusal: (refusal) => refusal.sentence,
    impact: () => CHANGES_TASKS,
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
        ...(input.zone === undefined ? {} : { zone: input.zone }),
      });

      return sent.kind === 'refused' ? refuse(sent.refusal) : done(sent);
    },
  };
}
