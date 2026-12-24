import { field } from '@heynixie/kernel';
import { z } from 'zod';

const listedNameSchema = z
  .string()
  .describe('The name of a skill on your skill list, such as invoice-format.');

const readPathSchema = z
  .string()
  .describe(
    "A file inside the skill's folder, such as references/fields.md. Leave it out for the skill's instructions.",
  );

export const readInputSchema = z.strictObject({
  name: listedNameSchema,
  path: readPathSchema.optional(),
});

export type ReadInput = z.infer<typeof readInputSchema>;

const instructionsReadSchema = z.strictObject({
  kind: z.literal('skill'),
  skill: z.string(),
  version: z.string(),
  text: field.outsideText(),
  files: z.array(field.outsideText()),
});

export const readOutputSchema = z.discriminatedUnion('kind', [
  instructionsReadSchema,
  z.strictObject({
    kind: z.literal('file'),
    skill: z.string(),
    version: z.string(),
    path: z.string(),
    text: field.outsideText(),
  }),
  z.strictObject({ kind: z.literal('not-listed'), skill: z.string() }),
  z.strictObject({ kind: z.literal('no-file'), skill: z.string(), path: z.string() }),
]);

export type ReadOutput = z.infer<typeof readOutputSchema>;

const fileInputSchema = z.strictObject({
  path: z
    .string()
    .describe(
      "The file's path inside the skill's folder, such as SKILL.md or references/fields.md.",
    ),
  text: z.string().describe("The file's whole text."),
});

export const writeInputSchema = z.strictObject({
  name: z
    .string()
    .describe(
      "The skill's name, which its folder takes, in lowercase words joined by hyphens, up to 64 characters, such as invoice-format.",
    ),
  version: z
    .string()
    .describe(
      'The version you read with skills_read. When the skill has changed since, nothing is written, and the refusal names the current version. Leave it out for a new skill.',
    )
    .optional(),
  files: z
    .array(fileInputSchema)
    .min(1)
    .describe(
      'Every file of the skill, because the set replaces the whole skill. SKILL.md opens with YAML frontmatter between --- lines that holds the name and a description, up to 1,024 characters, of when to use the skill. It can also list up to 64 exact tool names under covered-tools: your first call to one of those tools may then show you the skill in place of running, when you have not read it yet. A skill that lists tools has a body of at most 24,000 characters.',
    ),
});

export type WriteInput = z.infer<typeof writeInputSchema>;

const appliedSchema = z.strictObject({
  kind: z.literal('applied'),
  name: z.string(),
  version: z.string(),
});

const unchangedSchema = z.strictObject({
  kind: z.literal('unchanged'),
  name: z.string(),
  version: z.string(),
});

const staleSchema = z.strictObject({
  kind: z.literal('stale'),
  name: z.string(),
  version: z.string().nullable(),
});

const refusedSchema = z.strictObject({
  kind: z.literal('refused'),
  problems: z.array(z.string()).readonly(),
});

export const writeOutputSchema = appliedSchema;

export type WriteOutput = z.infer<typeof writeOutputSchema>;

export const writeRefusalSchema = z.discriminatedUnion('kind', [
  unchangedSchema,
  staleSchema,
  refusedSchema,
]);

export type WriteRefusal = z.infer<typeof writeRefusalSchema>;

export const editInputSchema = z.strictObject({
  name: listedNameSchema,
  version: z
    .string()
    .describe(
      'The version you read with skills_read. When the skill has changed since, nothing is written, and the refusal names the current version.',
    ),
  path: z
    .string()
    .describe(
      'The file you read, such as references/fields.md or SKILL.md for the whole file including its header. Leave it out to edit just the instructions.',
    )
    .optional(),
  body: z
    .string()
    .describe(
      'The new text, such as "Sort by date." It replaces the whole file at path, or the instructions alone when path is left out. Give body or append, not both.',
    )
    .optional(),
  append: z
    .string()
    .describe(
      'Text to add at the end. Start it with a newline for a new line. Give body or append, not both.',
    )
    .optional(),
});

export type EditInput = z.infer<typeof editInputSchema>;

export const editRefusalSchema = z.discriminatedUnion('kind', [
  unchangedSchema,
  staleSchema,
  refusedSchema,
  z.strictObject({ kind: z.literal('not-listed'), skill: z.string() }),
]);

export type EditRefusal = z.infer<typeof editRefusalSchema>;

export const retireInputSchema = z.strictObject({
  name: z.string().describe('The name of a skill you wrote, such as invoice-format.'),
});

export const retireOutputSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('retired'), name: z.string() }),
  z.strictObject({ kind: z.literal('restored'), name: z.string() }),
]);

export type RetireOutput = z.infer<typeof retireOutputSchema>;

export const retireRefusalSchema = z.strictObject({
  kind: z.literal('refused'),
  reason: z.string(),
});

const listedSkillSchema = z.strictObject({
  name: z.string(),
  layer: z.enum(['owner', 'assistant']),
  description: z.string(),
  version: z.string(),
  coveredTools: z.array(z.string()),
  files: z.array(z.string()),
});

export const listOutputSchema = z.strictObject({ skills: z.array(listedSkillSchema) });
