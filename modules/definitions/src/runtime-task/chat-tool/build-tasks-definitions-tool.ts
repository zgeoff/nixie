import { parseJSONObject } from '@heynixie/log/records';
import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { taskContextSchema } from '../../task/definition-only-schema';
import { readDefinitionListings } from '../read-definition-listings';
import type { ChatToolOptions } from './chat-tool-options';
import { notReadyMessage } from './chat-tool-options';

const nestedItemSchema = z.strictObject({
  definitionID: z.string(),
  name: z.string().nullable(),
  context: taskContextSchema.nullable(),
  enabled: z.boolean(),
  isInForce: z.boolean(),
  outOfForce: z
    .enum(['disabled', 'spent', 'removed', 'unreadable'])
    .nullable()
    .describe(
      'why the definition is out of force, or null when it is in force: spent for a ' +
        'one-shot whose time has fired or was skipped, removed for one that a change ' +
        'removed, unreadable for a version whose body is lost',
    ),
  removedBy: z
    .string()
    .nullable()
    .describe(
      'the short ID of the change that removed the definition, the changeID that ' +
        'task.undefine returned; null unless outOfForce is removed',
    ),
  held: z.enum(['stopped', 'paused', 'limit']).nullable(),
  trigger: z.looseObject({}).nullable(),
  rendered: z.string().nullable(),
  next: z.string().nullable(),
  tools: z.array(z.string()),
  origin: z.enum(['definitions', 'nixie']),
});

const definitionsSchema = z.array(nestedItemSchema);

const outputSchema = z.strictObject({
  definitions: definitionsSchema,
});

// Held by the conversation alone.
export function buildTasksDefinitionsTool(options: ChatToolOptions): ToolDefinition {
  return defineTool({
    name: 'task.list_definitions',
    description:
      'Lists every task definition, removed ones included, each with its ID, name, trigger ' +
      'in words, next fire, tools, context (fresh or continuing), whether it is in force, and origin: definitions for one ' +
      'from the definitions repo, or nixie for one made here. Use it to see which tasks you ' +
      'have and when they fire, and before you change one with task.define or remove one ' +
      'with task.undefine. To check what a task did, use task.list_runs. held marks a ' +
      'definition that {{ owner.name }} stopped, paused or held at a limit, which has no ' +
      'next fire until {{ owner.name }} acts. outOfForce says why one is out of force: disabled, spent for a ' +
      'one-time task that fired or was skipped, removed, or unreadable. removedBy gives the ' +
      'change that removed one.',
    input: z.strictObject({}),
    output: outputSchema,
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
  });
}
