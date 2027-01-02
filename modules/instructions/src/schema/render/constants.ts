import { z } from 'zod';
import { agentIDSchema, editInputSchema } from '../constants.ts';

export const renderThreadIDSchema = z
  .string()
  .min(1)
  .describe(
    'A thread where the agent takes part, such as thd_2k4. Leave it out to preview without a thread.',
  );

const instructionsDraftSchema = z.strictObject({
  version: editInputSchema.shape.version,
  instructions: z.string().describe('The whole new text of this agent’s instructions.'),
});

const promptDraftSchema = editInputSchema.omit({ agentID: true, reason: true });

export const renderInputSchema = z.strictObject({
  agentID: agentIDSchema.describe('The agent ID from agents_list, such as agt_7f2.'),
  threadID: renderThreadIDSchema.exactOptional(),
  draft: z
    .union([promptDraftSchema, instructionsDraftSchema])
    .exactOptional()
    .describe(
      'An unsaved edit, such as {"version":null,"instructions":"Use miles."}, or a change in the form used by instructions_edit. Leave it out to read the current prompt.',
    ),
});

const partSchema = z.strictObject({
  id: z.string(),
  section: z.enum(['shared', 'agent', 'thread']),
  text: z.string(),
  source: z.enum(['built-in', 'saved', 'draft', 'profile', 'generated', 'distribution']),
  affects: z.enum(['every-agent', 'this-agent', 'this-thread']),
  editable: z.boolean(),
  leftOut: z.string().nullable(),
});

const toolSchema = z.strictObject({ name: z.string(), description: z.string() });

const versionSchema = z.strictObject({
  prompt: z.string(),
  itemID: z.string().nullable(),
  version: z.int(),
});

export const renderOutputSchema = z.strictObject({
  system: z.string(),
  parts: z.array(partSchema).readonly(),
  tools: z.array(toolSchema).readonly(),
  warnings: z.array(z.string()).readonly(),
  versions: z.array(versionSchema).readonly(),
});

export const renderRefusalSchema = z.strictObject({
  // stale: the text changed after the version that the draft starts from. unknown-name: the draft
  // names a part or a value that the prompt doesn't have.
  kind: z.enum(['unavailable', 'draft', 'stale', 'unknown-name']),
  message: z.string(),
});

export type RenderInput = z.infer<typeof renderInputSchema>;

export type RenderedThreadPrompt = z.infer<typeof renderOutputSchema>;

export type RenderRefusal = z.infer<typeof renderRefusalSchema>;
