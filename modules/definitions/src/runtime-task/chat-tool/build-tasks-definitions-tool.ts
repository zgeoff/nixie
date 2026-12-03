import { parseJSONObject } from '@heynixie/log/records';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { readDefinitionListings } from '../read-definition-listings';
import type { ChatToolOptions } from './chat-tool-options';
import { notReadyMessage } from './chat-tool-options';

// Held by the conversation alone.
export function buildTasksDefinitionsTool(options: ChatToolOptions): ToolDefinition {
  return {
    name: 'task.list_definitions',
    description:
      'Lists every task definition: its ID, name, trigger in words, next fire and ' +
      'tools, whether it is in force, and whether it comes from the definitions repo or from ' +
      'a change made here. Use it to see which tasks you have and when they fire, and before ' +
      'you change one with task.define or remove one with task.undefine. To check what a task ' +
      'did, use task.list_runs. A definition that the user stopped, paused or held at a limit shows ' +
      'that hold in held, and no next fire until the user acts on it. A definition out of force ' +
      'says why in outOfForce: disabled, spent for a one-shot that fired or was skipped, ' +
      'removed, or unreadable for a version whose body is lost. A removed one gives in ' +
      'removedBy the changeID that task.undefine returned, and has nothing left for ' +
      'task.undefine to remove.',
    input: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      type: 'object',
      properties: {
        definitions: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              definitionID: { type: 'string' },
              name: { type: ['string', 'null'] },
              enabled: { type: 'boolean' },
              isInForce: { type: 'boolean' },
              outOfForce: {
                type: ['string', 'null'],
                enum: ['disabled', 'spent', 'removed', 'unreadable', null],
                description:
                  'why the definition is out of force, or null when it is in force: spent for a ' +
                  'one-shot whose time has fired or was skipped, removed for one that a change ' +
                  'removed, unreadable for a version whose body is lost',
              },
              removedBy: {
                type: ['string', 'null'],
                description:
                  'the short ID of the change that removed the definition, the changeID that ' +
                  'task.undefine returned; null unless outOfForce is removed',
              },
              held: { type: ['string', 'null'], enum: ['stopped', 'paused', 'limit', null] },
              trigger: { type: ['object', 'null'] },
              rendered: { type: ['string', 'null'] },
              next: { type: ['string', 'null'] },
              tools: { type: 'array', items: { type: 'string' } },
              origin: { type: 'string', enum: ['definitions', 'nixie'] },
            },
            required: [
              'definitionID',
              'name',
              'enabled',
              'isInForce',
              'outOfForce',
              'removedBy',
              'held',
              'trigger',
              'rendered',
              'next',
              'tools',
              'origin',
            ],
            additionalProperties: false,
          },
        },
      },
      required: ['definitions'],
      additionalProperties: false,
    },
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      results: { definitions: 'owner_data' },
    },
    execution: 'direct',
    run: async () => {
      const context = options.readDefinitions();

      if (context === null) {
        return { status: 'error', message: notReadyMessage };
      }

      const definitions = await readDefinitionListings(context.log.writer.db, {
        now: context.log.writer.clock.now(),
        readZone: options.readZone,
      });

      return { status: 'ok', result: parseJSONObject(JSON.stringify({ definitions })) };
    },
  };
}
