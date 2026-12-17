import type { taskMessageResultSchema } from '@heynixie/contract';
import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition, ToolOutcome } from '@heynixie/tools/definition';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { TaskMessaging, TasksContext } from '../../types';
import { getTaskName } from '../get-task-name';
import type { TaskMessageRefusal } from '../message/plan-task-message';
import { readTaskDirectory } from '../read-task-directory';
import { renderHeldNote } from '../render-held-note';
import { writeTaskMessage } from './write-task-message';

const inputSchema = z.strictObject({
  to: z
    .string()
    .describe(
      'The ID of the task, as task.list shows it, such as t6m2k9p4xa, or conversation ' +
        'for the chat with {{ owner.name }}. To answer a message, send it to the sender: ' +
        'conversation for a message from the chat with {{ owner.name }}.',
    ),
  kind: z
    .enum(['progress', 'question', 'request', 'report', 'reply', 'chat'])
    .describe(
      'question or request when you need an answer, reply to answer a message, or ' +
        'progress, report or chat for news that needs no answer.',
    ),
  body: z.string().min(1).max(8000).describe('The message, up to 8,000 characters.'),
  replyTo: z
    .string()
    .exactOptional()
    .describe(
      'For a reply, the ID of the message it answers, as that message shows it. Leave ' +
        'it out for a message that answers none.',
    ),
  wake: z
    .boolean()
    .exactOptional()
    .describe(
      'false to leave the message for the next time the task wakes. Leave it out to ' +
        'wake the task now, when a message can wake it.',
    ),
});

export function buildTaskMessageTool(
  context: Pick<TasksContext, 'clock' | 'definitions' | 'log' | 'readDefinitionVersion'>,
  messaging: TaskMessaging,
): ToolDefinition {
  return defineTool({
    name: 'task.message',
    loaded: true,
    description:
      'Sends a message to another task, or to the chat with {{ owner.name }}, and returns ' +
      'its message ID. Use it to give a task more work, ask it something, answer it, or ' +
      'pass on news. After a question or a request to a task that is running or that a ' +
      'message can wake, you wait on that task until its reply comes, even with wake false. ' +
      'A task that a message cannot wake, such as one asleep until its next run, reads the ' +
      'message then, and any reply comes as a new message. A task that has sent its report ' +
      'and stays open still takes messages. A task that has ended, by finishing for good, ' +
      'failing or closing, takes none.',
    input: inputSchema,
    output: z.strictObject({
      messageID: z.string(),
      woke: z.boolean(),
      hop: wholeNumber(),
      note: z.string().exactOptional(),
    }),
    declaration: {
      effects: ['write'],
      destinations: [],
      amount: null,
      content: ['body'],
      results: {
        messageID: 'owner_data',
        woke: 'owner_data',
        hop: 'owner_data',
        note: 'owner_data',
      },
    },
    execution: 'direct',
    run: async (call, tool): Promise<ToolOutcome> => {
      const input = call.input;

      const directory = await readTaskDirectory(context, messaging);

      const outcome = await writeTaskMessage(context, directory, {
        from: tool.run.thread,
        to: input.to,
        kind: input.kind,
        body: input.body,
        replyTo: input.replyTo ?? null,
        wake: input.wake ?? true,
        stepRunID: tool.run.stepRunID ?? null,
      });

      if (outcome.status === 'refused') {
        return { status: 'error', message: renderRefusal(directory, outcome.refusal) };
      }

      const name = getTaskName(directory, input.to);

      const note = renderHeldNote({
        hold: outcome.hold,
        kind: input.kind,
        name,
        messageID: outcome.messageID,
        hop: outcome.hop,
        ownerName: messaging.ownerName,
      });

      return {
        status: 'ok',
        result: {
          messageID: outcome.messageID,
          woke: outcome.woke,
          hop: outcome.hop,
          ...(note === null ? {} : { note }),
        } satisfies z.input<typeof taskMessageResultSchema>,
      };
    },
  });
}

function renderRefusal(messaging: TaskMessaging, refusal: TaskMessageRefusal): string {
  return match(refusal)
    .with({ reason: 'empty_body' }, () => 'a message needs a body')
    .with({ reason: 'self' }, () => 'a task cannot message itself')
    .with(
      { reason: 'unknown_task' },
      (unknown) => `no task you can message has the ID ${unknown.taskID}; task.list gives the IDs`,
    )
    .with(
      { reason: 'finished' },
      (finished) =>
        `${getTaskName(messaging, finished.taskID)} has ended and takes no messages; start a new task for more work`,
    )
    .with(
      { reason: 'unknown_reply' },
      (unknown) => `replyTo names ${unknown.messageID}, which is no message sent to you`,
    )
    .with(
      { reason: 'stale_step' },
      () => 'this call comes from a step that no longer holds its task, so nixie sent nothing',
    )
    .exhaustive();
}
