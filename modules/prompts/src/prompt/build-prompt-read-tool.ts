import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition, ToolOutcome } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { PromptID, PromptOverride, PromptToolsContext, PromptsInForce } from '../types';
import { collectAcceptedPaths } from './collect-accepted-paths';
import { promptIDInput } from './prompt-id-input';
import { promptRegistry } from './prompt-registry';
import { readPromptEditBase } from './read-prompt-edit-base';

export interface PromptReadContext extends Partial<Pick<PromptToolsContext, 'readSource'>> {
  readonly readInForce: () =>
    | (Pick<PromptsInForce, 'prompts' | 'personaVersion'> & { readonly persona: string })
    | null;
}

const nestedItemSchema = z.strictObject({
  name: z.string(),
  text: z.string().describe('the built-in text'),
  paths: z.array(z.string()),
  override: z.string().nullable().describe('the text the definitions in force put in its place'),
});

const partsSchema = z
  .array(nestedItemSchema)
  .describe('the parts in the order they fill, so a part may read only those before it');

const templateSchema = z.strictObject({
  text: z.string().describe('the default template'),
  paths: z.array(z.string()),
  override: z
    .string()
    .nullable()
    .describe('the template the definitions in force put in its place'),
});

const unavailableSchema = z.strictObject({ status: z.literal('unavailable') });

const pendingSchema = z.strictObject({
  status: z.enum(['queued', 'open', 'awaiting_promotion']),
  pullRequest: z.string().nullable(),
  version: z.string(),
  parts: z.record(z.string(), z.string()).exactOptional(),
  template: z.string().nullable().exactOptional(),
  text: z.string().exactOptional(),
});

const outputSchema = z.strictObject({
  id: z.string(),
  version: z.string(),
  pending: z.union([unavailableSchema, pendingSchema]).nullable(),
  text: z.string().exactOptional(),
  parts: partsSchema.exactOptional(),
  template: templateSchema.exactOptional(),
});

export function buildPromptReadTool(context: PromptReadContext): ToolDefinition {
  return defineTool({
    name: 'prompt.read',
    description: [
      "Reads the text of your persona, or a prompt with each part's built-in text, the ",
      String.raw`default template that arranges the parts, the \{{ path }} values each part and the `,
      "template may read, and the override of each in {{ owner.name }}'s definitions, or ",
      'null. Use it before prompt.edit or when ',
      '{{ owner.name }} asks how nixie is told to behave. Parts fill in order, and a part may ',
      'read only the parts before it. The top level is live. When pending is queued, open or awaiting_promotion, edit its version and text instead. A missing pending part uses the built-in text. If pending is unavailable, retry before editing.',
    ].join(''),
    input: z.strictObject({ id: promptIDInput }),
    output: outputSchema,
    declaration: {
      effects: ['read'],
      destinations: [],
      amount: null,
      content: [],
      results: {
        id: 'owner_data',
        version: 'owner_data',
        pending: 'owner_data',
        text: 'owner_data',
        parts: 'owner_data',
        template: 'owner_data',
      },
    },
    execution: 'direct',
    run: async (call) => {
      const id = call.input.id;
      const inForce = context.readInForce();

      const base = await readPromptEditBase(context, id, inForce);

      if (id === 'persona') {
        const outcome: ToolOutcome =
          inForce === null
            ? { status: 'error', message: 'no definitions are in force yet' }
            : {
                status: 'ok',
                result: {
                  id,
                  version: inForce.personaVersion,
                  text: inForce.persona,
                  pending: base.pending,
                },
              };

        return outcome;
      }

      return buildPromptOutcome(id, inForce?.prompts[id] ?? null, base);
    },
  });
}

function buildPromptOutcome(
  id: PromptID,
  override: PromptOverride | null,
  base: Awaited<ReturnType<typeof readPromptEditBase>>,
): ToolOutcome {
  const entry = promptRegistry[id];

  // The registry's entries differ in context type, so their part maps widen to any without a
  // shared annotation.
  const entryParts: Readonly<Record<string, { readonly text: string }>> = entry.parts;

  const parts = Object.entries(entryParts).map(([name, part]) => ({
    name,
    text: part.text,
    paths: collectAcceptedPaths(id, name),
    override: override?.parts[name] ?? null,
  }));

  return {
    status: 'ok',
    result: {
      id,
      version: base.version,
      pending: base.pending,
      parts,
      template: {
        text: entry.template,
        paths: collectAcceptedPaths(id, null),
        override: override?.template ?? null,
      },
    },
  };
}
