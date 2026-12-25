import { field } from '@heynixie/kernel';
import { MAX_TEXT_CHANGES } from '@heynixie/text-edit';
import { z } from 'zod';
import { SKILL_SUBJECT_TYPE } from '../constants.ts';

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

const notListedSchema = z.strictObject({ kind: z.literal('not-listed'), skill: z.string() });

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
  notListedSchema,
]);

export type WriteRefusal = z.infer<typeof writeRefusalSchema>;

const changeSchema = z.strictObject({
  find: z
    .string()
    .min(1)
    .describe(
      'The exact text to replace, such as "net 30". It has to match once, unless all is true.',
    ),
  replace: z
    .string()
    .describe('The text that takes its place. Leave it empty to delete the match.'),
  all: z.boolean().describe('true replaces every match.').optional(),
});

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
      'The new text, such as "Sort by date." It replaces the whole file at path, or the instructions alone when path is left out. Give it alone, without changes or append.',
    )
    .optional(),
  changes: z
    .array(changeSchema)
    .min(1)
    .max(MAX_TEXT_CHANGES)
    .describe(
      `Passages to replace, up to ${String(MAX_TEXT_CHANGES)}, each in the text that the one before it left.`,
    )
    .optional(),
  append: z
    .string()
    .describe('Text to add at the end, after the changes. Start it with a newline for a new line.')
    .optional(),
});

export type EditInput = z.infer<typeof editInputSchema>;

export const editRefusalSchema = z.discriminatedUnion('kind', [
  unchangedSchema,
  staleSchema,
  refusedSchema,
  notListedSchema,

  // change is the place in changes of the one that failed, from 0
  z.strictObject({ kind: z.literal('no-match'), change: z.int() }),
  z.strictObject({ kind: z.literal('many-matches'), change: z.int(), count: z.int() }),
  z.strictObject({ kind: z.literal('too-long') }),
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

export const retireRefusalSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('refused'), reason: z.string() }),
  notListedSchema,
]);

export type RetireRefusal = z.infer<typeof retireRefusalSchema>;

const listedSkillSchema = z.strictObject({
  // null for a skill that a feature brings, and so is number
  skillID: z.string().nullable(),
  name: z.string(),
  layer: z.enum(['yours', 'assistant', 'included']),
  state: z.enum(['in-force', 'stood-in-for', 'retired']),
  isOn: z.boolean(),
  description: z.string(),
  version: z.string(),
  number: z.int().nullable(),
  coveredTools: z.array(z.string()),
  files: z.array(z.string()),
});

export type ListedSkillView = z.infer<typeof listedSkillSchema>;

export const listOutputSchema = z.strictObject({ skills: z.array(listedSkillSchema) });

export const openInputSchema = z.union([
  z.strictObject({
    skillID: field.id(SKILL_SUBJECT_TYPE),
    version: z.int().positive().describe('Left out, the newest.').optional(),
  }),
  z.strictObject({ name: z.string().describe('The name of a skill that a feature brings.') }),
]);

const fileViewSchema = z.strictObject({ path: z.string(), text: z.string() });

export type FileView = z.infer<typeof fileViewSchema>;

const skillChangeSchema = z.strictObject({
  changeID: z.string(),
  kind: z.enum(['write', 'edit', 'retire', 'restore']),
  version: z.int(),
  atMs: field.time(),
  actorID: z.string(),
});

export const openOutputSchema = z.strictObject({
  ...listedSkillSchema.shape,

  contents: z.array(fileViewSchema),

  // what was in force for the name until that version, or null once it is forgotten
  before: z.array(fileViewSchema).nullable(),

  // the skill of the user's that it stands in front of, if any
  yours: z.array(fileViewSchema).nullable(),

  // newest first
  history: z.array(skillChangeSchema),
});

export type OpenOutput = z.infer<typeof openOutputSchema>;

const notFoundSchema = z.strictObject({ kind: z.literal('not-found') });

export const openRefusalSchema = notFoundSchema;
export const switchInputSchema = z.strictObject({ name: z.string(), isOn: z.boolean() });
export const switchOutputSchema = z.strictObject({ isOn: z.boolean() });
export const switchRefusalSchema = notFoundSchema;
export const NOTICES_LIMIT = { most: 200, default: 50 } as const;

export const noticesInputSchema = z.strictObject({
  limit: z.int().min(1).max(NOTICES_LIMIT.most).optional(),
});

const noticeSchema = z.strictObject({
  changeID: z.string(),
  actionID: z.string(),
  skillID: z.string(),
  name: z.string(),
  atMs: field.time(),
  version: z.string(),
  number: z.int(),

  // no skill had the name
  isNew: z.boolean(),

  // one of the user's is behind it
  hasYours: z.boolean(),
  undo: z.enum(['available', 'undone', 'changed-since']),
});

export type SkillNotice = z.infer<typeof noticeSchema>;

export const noticesOutputSchema = z.array(noticeSchema);
export const undoInputSchema = z.strictObject({ changeID: z.string() });
export const undoOutputSchema = z.strictObject({ state: z.enum(['in-force', 'retired']) });

export type UndoOutput = z.infer<typeof undoOutputSchema>;

export const undoRefusalSchema = z.discriminatedUnion('kind', [
  notFoundSchema,
  z.strictObject({ kind: z.literal('changed-since') }),
  z.strictObject({ kind: z.literal('version-forgotten') }),
]);

export type UndoRefusal = z.infer<typeof undoRefusalSchema>;
