import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { PROMPT_IDS } from '../prompt/constants.ts';

const baseSchema = z
  .int()
  .positive()
  .nullable()
  .describe('The version you read, or null when there is none yet.');

const personaChangeSchema = z.strictObject({
  kind: z.literal('persona'),
  text: field.ownerText().describe("The persona's whole text, or empty for none."),
  base: baseSchema,
});

const partTextSchema = field.ownerText();

const overrideChangeSchema = z.strictObject({
  kind: z.literal('override'),
  prompt: z.enum(PROMPT_IDS),
  parts: z
    .record(z.string(), partTextSchema)
    .describe("Each part's replacement text by the part's name; leave a part out to keep it."),
  template: partTextSchema.nullable(),
  base: baseSchema,
});

export const changeInputSchema = z.discriminatedUnion('kind', [
  personaChangeSchema,
  overrideChangeSchema,
]);

export type ChangeInput = z.infer<typeof changeInputSchema>;

export const changeRefusalSchema = z.discriminatedUnion('code', [
  z.strictObject({ code: z.literal('stale'), current: z.int().nullable() }),
  z.strictObject({ code: z.literal('unchanged') }),
  z.strictObject({ code: z.literal('damaged'), detail: z.string() }),
]);

const overrideIssueSchema = z.strictObject({
  path: z.array(z.string()).readonly(),
  message: z.string(),
});

const overrideOutputSchema = z.strictObject({
  parts: z.record(z.string(), z.string()),
  template: z.string().nullable(),
  version: z.int(),

  // Why the prompt is the built-in one in place of this override, as a change refuses the same
  // override now. Empty while the override is in use.
  issues: z.array(overrideIssueSchema).readonly(),
});

export const readOutputSchema = z.strictObject({
  persona: z.strictObject({ text: z.string(), version: z.int() }).nullable(),
  session: overrideOutputSchema.nullable(),
  task: overrideOutputSchema.nullable(),
});

export type ReadOutput = z.infer<typeof readOutputSchema>;
