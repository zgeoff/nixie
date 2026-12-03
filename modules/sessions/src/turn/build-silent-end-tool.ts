import type { TaskMessaging } from '@heynixie/tasks/task';
import type { ToolDefinition, ToolOutcome } from '@heynixie/tools/definition';
import { match } from 'ts-pattern';

export const silentEndToolName = 'turn.end_silently';

export function buildSilentEndTool(messaging: Pick<TaskMessaging, 'ownerName'>): ToolDefinition {
  const owner = messaging.ownerName;

  return {
    name: silentEndToolName,
    description:
      'Ends this turn with nothing sent: no reply to {{ owner.name }} and no task message. Use ' +
      'it when only a task message or a timer woke you and nothing needs saying, in place of ' +
      'a reply that only says so. Call it last, and write nothing after it. When this turn ' +
      'holds a message from {{ owner.name }}, it refuses, and you reply.',
    input: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      type: 'object',
      properties: { note: { type: 'string' } },
      required: ['note'],
      additionalProperties: false,
    },
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: [],
      results: { note: 'owner_data' },
    },
    execution: 'direct',
    run: (_call, tool): Promise<ToolOutcome> => {
      const endSilently = tool.run.session?.endSilently;

      if (endSilently === undefined) {
        return Promise.resolve({ status: 'error', message: 'only a model turn can end silently' });
      }

      return Promise.resolve(
        match(endSilently())
          .returnType<ToolOutcome>()
          .with('ended', () => ({
            status: 'ok',
            endsTurn: true,
            result: {
              note: 'This turn ends with nothing sent. Write no more text.',
            },
          }))
          .with('refused', () => ({
            status: 'error',
            message: `this turn has a message from ${owner}, so reply`,
          }))
          .exhaustive(),
      );
    },
  };
}
