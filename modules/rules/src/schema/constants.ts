import { z } from 'zod';
import { ruleBodySchema } from './rule-body-schema.ts';

export const ruleIDSchema = z.string().min(1).describe("The rule's short ID, such as rul_3k9a.");
const ruleStateSchema = z.enum(['active', 'retired']);

export const listInputSchema = z.object({ state: z.enum(['active', 'retired', 'any']).optional() });
const conditionWordsSchema = z.object({ note: z.string(), words: z.string(), cel: z.string() });

export const ruleWordsSchema = z.object({
  words: z.string(),

  // only for a rule with a condition
  condition: conditionWordsSchema.optional(),
});

const listedRuleSchema = z.object({
  rule: z.string(),
  item: z.string(),
  version: z.int(),
  state: ruleStateSchema,
  atMs: z.int(),
  body: ruleBodySchema.nullable(),
  issues: z.array(z.string()),

  // null when the rule can't be read
  words: ruleWordsSchema.nullable(),

  // null when it never decided an action
  lastDecidedAtMs: z.int().nullable(),

  // the short ID of the mandate that holds the rule, or null
  mandateID: z.string().nullable(),
});

export const listOutputSchema = z.array(listedRuleSchema);

const ruleVersionSchema = z.object({
  version: z.int(),
  atMs: z.int(),
  actorID: z.string(),
  body: ruleBodySchema.nullable(),
});

export const historyOutputSchema = z.array(ruleVersionSchema);
export const missingSchema = z.object({ code: z.literal('missing') });
const baseSchema = z.int().describe('The version of the rule that you read.');

// A change as the code reads it, which holds exactly the fields that its kind takes.
export const ruleChangeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('write'), body: ruleBodySchema }),
  z.strictObject({
    kind: z.literal('edit'),
    rule: ruleIDSchema,
    base: baseSchema,
    body: ruleBodySchema,
  }),
  z.strictObject({ kind: z.literal('retire'), rule: ruleIDSchema, base: baseSchema }),
  z.strictObject({ kind: z.literal('restore'), rule: ruleIDSchema, base: baseSchema }),
]);

export type ChangeInput = z.output<typeof ruleChangeSchema>;

// The same change in one flat object, because a model API shows no fields of a tool whose input is a
// choice of objects.
export const changeInputSchema = z
  .strictObject({
    kind: z
      .enum(['write', 'edit', 'retire', 'restore'])
      .describe('write adds a rule. The others change the one that rule names.'),
    rule: ruleIDSchema
      .optional()
      .describe("The rule's short ID, such as rul_3k9a. Leave it out to write one."),
    base: baseSchema
      .optional()
      .describe('The version of the rule that you read. Leave it out to write one.'),
    body: ruleBodySchema
      .optional()
      .describe(
        'The whole rule as it should be. To edit one, repeat what stays the same. Leave it out to retire or restore one.',
      ),
  })
  .superRefine((input, context) => {
    const parsed = ruleChangeSchema.safeParse(input);

    for (const issue of parsed.error?.issues ?? []) {
      context.addIssue({ code: 'custom', path: issue.path, message: issue.message });
    }
  });

export const changeOutputSchema = z.object({ rule: z.string(), version: z.int() });

export const changeRefusalSchema = z.discriminatedUnion('code', [
  z.object({ code: z.literal('stale'), current: z.int() }),
  z.object({ code: z.literal('missing') }),
  z.object({ code: z.literal('unchanged') }),
  z.object({ code: z.literal('damaged'), detail: z.string() }),
]);

const placeSchema = z.object({ kind: z.string(), id: z.string() });
const subjectSchema = z.object({ type: z.string(), id: z.string() });

const draftSchema = z.object({
  rule: ruleIDSchema
    .optional()
    .describe('The rule the draft would replace; leave it out for a new rule.'),
  body: ruleBodySchema,
});

const testedUseSchema = z.object({
  type: z.string(),
  id: z.string().describe("The thing's short ID."),
});

const rangedContactSchema = z.object({ origin: z.string(), within: z.string() });
const contactSchema = z.union([z.string(), rangedContactSchema]);

const testedImpactSchema = z.object({
  changesData: z.boolean(),
  undoable: z.boolean(),
  widensAccess: z.boolean(),
  destinations: z.array(placeSchema),
  effects: z
    .array(z.string())
    .min(1)
    .optional()
    .describe('What this one action does. Leave it out for all that the operation lists.'),
  contacts: z
    .union([z.literal('any'), z.array(contactSchema)])
    .optional()
    .describe(
      'Where its requests go, each a scheme, a host and a port, such as https://api.post.example, and any for every site. Leave it out for an action that contacts nothing.',
    ),
  uses: z.array(testedUseSchema).optional(),
  price: z
    .number()
    .nullable()
    .optional()
    .describe("In dollars, the distribution's one currency; null when nixie has no rate."),
});

const causeSchema = z.array(subjectSchema);

const testedActionSchema = z.object({
  operation: z.string(),
  actorID: z.string(),
  input: z.record(z.string(), z.unknown()),
  cause: causeSchema.optional(),
  impact: testedImpactSchema,
});

export const testInputSchema = z.object({ draft: draftSchema, action: testedActionSchema });
const testedCreditSchema = z.object({ rule: z.string(), version: z.int(), isDraft: z.boolean() });

const testedRulingSchema = z.object({
  kind: z.enum(['allow', 'ask', 'deny']),
  text: z.string(),
  credits: z.array(testedCreditSchema),
});

export const testOutputSchema = z.object({
  current: testedRulingSchema,
  draft: testedRulingSchema.extend({ words: ruleWordsSchema }),
  issues: z.array(z.string()),
});
