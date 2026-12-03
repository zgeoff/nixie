import type { taskMessageResultSchema } from '@heynixie/contract';
import { taskMessageInputSchema } from '@heynixie/contract';
import type { ToolDefinition, ToolOutcome } from '@heynixie/tools/definition';
import { match } from 'ts-pattern';
import type { z } from 'zod';
import type { TaskMessaging, TasksContext } from '../../types';
import { getTaskName } from '../get-task-name';
import type { TaskMessageRefusal } from '../message/plan-task-message';
import { readTaskDirectory } from '../read-task-directory';
import { renderHeldNote } from '../render-held-note';
import { writeTaskMessage } from './write-task-message';

export function buildTaskMessageTool(
  context: Pick<TasksContext, 'clock' | 'definitions' | 'log' | 'readDefinitionVersion'>,
  messaging: TaskMessaging,
): ToolDefinition {
  return {
    name: 'task.message',
    description:
      'Sends a message to another task, or to the conversation with {{ owner.name }}, and ' +
      'returns its message ID. Use it to give a task more work, ask it something, answer ' +
      'it, or pass on news. After a question or a request to a task that is running or that ' +
      'a message can wake, you wait on that task until its reply comes, even with wake ' +
      'false. A task that a message ' +
      'cannot wake, such as one asleep until its next run, reads the message then, and any ' +
      'reply comes as a new message. A finished task takes no messages. A message never counts as ' +
      "{{ owner.name }}'s own words, so when {{ owner.name }} asked for what it passes on, " +
      'name the messages that asked in onBehalfOf.',
    input: {
      type: 'object',
      properties: {
        to: {
          type: 'string',
          description:
            'The ID of the task, as task.list shows it, such as t6m2k9p4xa, or conversation ' +
            'for the conversation with {{ owner.name }}.',
        },
        kind: {
          type: 'string',
          enum: ['progress', 'question', 'request', 'report', 'reply', 'chat'],
          description:
            'question or request when you need an answer, reply to answer a message, or ' +
            'progress, report or chat for news that needs no answer.',
        },
        body: {
          type: 'string',
          minLength: 1,
          maxLength: 8000,
          description: 'The message, up to 8,000 characters.',
        },
        replyTo: {
          type: 'string',
          description:
            'For a reply, the ID of the message it answers, as that message shows it. Leave ' +
            'it out for a message that answers none.',
        },
        onBehalfOf: {
          type: 'array',
          items: { type: 'string', pattern: '^#?[0-9]{1,15}$' },
          maxItems: 20,
          description:
            "The event IDs of {{ owner.name }}'s own messages that asked for this, such as " +
            '["#123"]. A task message you got lists its own in on-behalf-of, and you may pass ' +
            'those on. Leave it out when {{ owner.name }} asked for none of it.',
        },
        wake: {
          type: 'boolean',
          description:
            'false to leave the message for the next time the task wakes. Leave it out to ' +
            'wake the task now, when a message can wake it.',
        },
      },
      required: ['to', 'kind', 'body'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: {
        messageID: { type: 'string' },
        woke: { type: 'boolean' },
        hop: { type: 'integer' },
        note: { type: 'string' },
      },
      required: ['messageID', 'woke', 'hop'],
      additionalProperties: false,
    },
    declaration: {
      effects: ['note'],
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
      const input = taskMessageInputSchema.parse(call.input);

      const directory = await readTaskDirectory(context, messaging);

      const outcome = await writeTaskMessage(context, directory, {
        from: tool.run.thread,
        to: input.to,
        kind: input.kind,
        body: input.body,
        replyTo: input.replyTo ?? null,
        onBehalfOf: input.onBehalfOf ?? [],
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
  };
}

function renderRefusal(messaging: TaskMessaging, refusal: TaskMessageRefusal): string {
  const owner = messaging.ownerName;

  return match(refusal)
    .with({ reason: 'empty_body' }, () => 'a message needs a body')
    .with({ reason: 'self' }, () => 'a task cannot message itself')
    .with(
      { reason: 'unknown_task' },
      (unknown) => `no task you can message has the ID ${unknown.taskID}; task.list gives the IDs`,
    )
    .with(
      { reason: 'finished' },
      (finished) => `${getTaskName(messaging, finished.taskID)} has finished and takes no messages`,
    )
    .with(
      { reason: 'unknown_reply' },
      (unknown) => `replyTo names ${unknown.messageID}, which is no message sent to you`,
    )
    .with(
      { reason: 'not_owner_message' },
      (stranger) =>
        `onBehalfOf takes only the event IDs of ${owner}'s own messages, and ${stranger.eventIDs.map((eventID) => `#${eventID}`).join(', ')} ${stranger.eventIDs.length === 1 ? 'is' : 'are'} not`,
    )
    .with(
      { reason: 'stale_step' },
      () => 'this call comes from a step that no longer holds its task, so nixie sent nothing',
    )
    .exhaustive();
}
