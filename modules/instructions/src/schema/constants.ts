import { field } from '@heynixie/kernel';
import { MAX_TEXT_CHANGES } from '@heynixie/text-edit';
import { z } from 'zod';

const promptSchema = z
  .string()
  .describe('persona for who you are, or a prompt that instructions_list names, such as session.');

export const agentIDSchema = z
  .string()
  .min(1)
  .describe(
    'The agent ID that agents_list returns, such as agt_7f2. Leave it out for your own persona or instructions.',
  );

export const readInputSchema = z.strictObject({
  prompt: promptSchema,
  agentID: agentIDSchema.exactOptional(),
  version: z
    .int()
    .positive()
    .exactOptional()
    .describe('An earlier version to read, such as 3. Leave it out for the text in force.'),
});

const changeSchema = z.strictObject({
  find: z
    .string()
    .min(1)
    .describe('The exact words to replace, such as "in one paragraph". They must match once.'),
  replace: z.string().describe('The words to put there. Leave it empty to take the words out.'),
  all: z
    .boolean()
    .exactOptional()
    .describe('true replaces every match. Leave it out to replace the one match.'),
});

export const editInputSchema = z.strictObject({
  prompt: promptSchema,
  agentID: agentIDSchema.exactOptional(),
  part: z
    .string()
    .exactOptional()
    .describe(
      "A part's name from instructions_read, such as conversation, or _template for the layout that puts the parts in order. Leave it out for the persona, and to reset a whole prompt.",
    ),
  version: z
    .int()
    .positive()
    .nullable()
    .describe('The version that instructions_read gave, such as 6, or null when it gave null.'),
  body: z
    .string()
    .exactOptional()
    .describe(
      'The whole new text, such as "Reply in one short paragraph." Give body, or changes and append, or reset.',
    ),
  changes: z
    .array(changeSchema)
    .min(1)
    .max(MAX_TEXT_CHANGES)
    .exactOptional()
    .describe('Passages to replace, each in the result of the one before it.'),
  append: z
    .string()
    .min(1)
    .exactOptional()
    .describe(
      'Text to add at the end, after the changes, such as " Keep the dates." Start it with a newline for a new line.',
    ),
  reset: z
    .literal(true)
    .exactOptional()
    .describe(
      'true restores the built-in words for a shared part, or the whole shared prompt when you leave part out. For agent text, true removes the text. Give reset with no body, changes or append.',
    ),
  reason: z
    .string()
    .exactOptional()
    .describe(
      'Why the text should change, in a sentence for {{ owner.name }}, such as "Replies run long, so ask for shorter ones."',
    ),
});

export type EditInput = z.infer<typeof editInputSchema>;

const issueSchema = z.strictObject({
  path: z.array(z.string()).readonly(),
  message: z.string(),
});

const issuesSchema = z.array(issueSchema).readonly();

export const editOutputSchema = z.strictObject({
  version: z.int(),

  // Empty, because an edit is refused for any issue in the prompt that it makes.
  issues: issuesSchema,
});

export const previewOutputSchema = z.strictObject({
  // the card's line on the safety part, or null when the edit does nothing to it
  safety: z.string().nullable(),
});

const versionNowSchema = z.int().nullable();

export const editRefusalSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('stale'), current: versionNowSchema }),
  z.strictObject({ kind: z.literal('unchanged') }),
  z.strictObject({ kind: z.literal('no-match'), change: z.int() }),
  z.strictObject({ kind: z.literal('many-matches'), change: z.int(), count: z.int() }),
  z.strictObject({ kind: z.literal('too-long') }),
  z.strictObject({ kind: z.literal('issues'), issues: issuesSchema }),
  z.strictObject({ kind: z.literal('damaged'), detail: z.string() }),
]);

export type EditRefusal = z.infer<typeof editRefusalSchema>;

const safetySchema = z.enum(['built-in', 'replaced', 'left-out']).nullable();

const listedPromptSchema = z.strictObject({
  prompt: z.string(),
  version: versionNowSchema,

  // false for a prompt that the user changed and this nixie doesn't have
  isHere: z.boolean(),
  isUsed: z.boolean(),
  safety: safetySchema,
});

const selectableThreadSchema = z.strictObject({ threadID: z.string(), name: z.string() });

const selectableAgentSchema = z.strictObject({
  agentID: z.string(),
  name: z.string(),
  threads: z.array(selectableThreadSchema).readonly(),
});

const selectionSchema = z.strictObject({
  defaultAgentID: z.string().nullable(),
  agents: z.array(selectableAgentSchema).readonly(),
});

export const listOutputSchema = z.strictObject({
  prompts: z.array(listedPromptSchema),
  selection: selectionSchema.exactOptional(),
});

export type ListOutput = z.infer<typeof listOutputSchema>;

const personaOutputSchema = z.strictObject({
  prompt: z.enum(['persona', 'instructions']),
  version: versionNowSchema,
  text: field.ownerText(),
});

const promptTextSchema = z.strictObject({
  // null for a part that the prompt no longer has
  builtIn: z.string().nullable(),
  yours: field.ownerText().nullable(),
  values: z.array(z.string()).readonly(),
});

const promptPartSchema = promptTextSchema.extend({ name: z.string() });

const promptOutputSchema = z.strictObject({
  prompt: z.string(),
  version: versionNowSchema,

  // false while the built-in prompt serves in its place, for the reasons in issues
  isUsed: z.boolean(),
  issues: issuesSchema,
  safety: safetySchema,
  parts: z.array(promptPartSchema).readonly(),
  template: promptTextSchema,
});

export const readOutputSchema = z.union([personaOutputSchema, promptOutputSchema]);

export type ReadOutput = z.infer<typeof readOutputSchema>;

const promptNamesSchema = z.array(z.string()).readonly();

export const readRefusalSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('no-agent') }),
  z.strictObject({ kind: z.literal('no-prompt'), prompts: promptNamesSchema }),
  z.strictObject({ kind: z.literal('no-version'), current: versionNowSchema }),
]);

export type ReadRefusal = z.infer<typeof readRefusalSchema>;

export const versionsInputSchema = z.strictObject({
  prompt: promptSchema,
  agentID: agentIDSchema.exactOptional(),
});

const versionSchema = z.strictObject({
  version: z.int(),
  atMs: field.time(),
  actorID: z.string(),
  reason: z.string().nullable(),
  isForgotten: z.boolean(),
});

export const versionsOutputSchema = z.strictObject({
  versions: z.array(versionSchema).readonly(),
});
