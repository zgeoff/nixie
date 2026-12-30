import { z } from 'zod';
import { ruleInputSchema } from './rule-body-schema.ts';

// Keep these event names for replay of grants approved before the threads upgrade.
export const TASK_RULE_WRITTEN_KIND = 'rules.task-rule-written';
export const GRANT_OFFERED_KIND = 'rules.grant-offered';
export const GRANT_OFFER_CLOSED_KIND = 'rules.grant-offer-closed';
export const ruleIDSchema = z.string().min(1).describe("The rule's short ID, such as rul_3k9a.");
const ruleStateSchema = z.enum(['active', 'retired']);

export const listInputSchema = z.object({
  state: z
    .enum(['active', 'retired', 'any'])
    .optional()
    .describe('Which rules to list. Defaults to active.'),
});

const conditionWordsSchema = z.object({
  note: z.string(),

  // who wrote the note: you, or nixie for a rule that the assistant or nixie itself wrote
  noteBy: z.enum(['you', 'nixie']),
  words: z.string(),
  cel: z.string(),
});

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
  body: ruleInputSchema.nullable(),
  issues: z.array(z.string()),

  // null when the rule can't be read
  words: ruleWordsSchema.nullable(),

  // the short ID of the mandate that holds the rule, or null
  mandateID: z.string().nullable(),
});

export const listOutputSchema = z.array(listedRuleSchema);

const ruleVersionSchema = z.object({
  version: z.int(),
  atMs: z.int(),
  actorID: z.string(),
  body: ruleInputSchema.nullable(),
});

export const historyOutputSchema = z.array(ruleVersionSchema);
export const missingSchema = z.object({ code: z.literal('missing') });
const namedAgentSchema = z.object({ agentID: z.string(), name: z.string() });

export const unknownCallerSchema = z.object({
  code: z.literal('unknown_caller'),
  message: z.string(),
  unknownIDs: z.array(z.string()),
  agents: z.array(namedAgentSchema),
});

export const testRefusalSchema = z.discriminatedUnion('code', [missingSchema, unknownCallerSchema]);

export const laterTimesSchema = z.object({
  afterMinutes: z.int().min(1),

  // on a 24-hour clock, such as 18:00
  eveningAt: z.string(),
  morningAt: z.string(),
});

export type LaterTimes = Readonly<z.output<typeof laterTimesSchema>>;

const baseSchema = z.int().describe('The version of the rule that you read.');

// A change as the code reads it, which holds exactly the fields that its kind takes.
const ruleChangeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('write'), body: ruleInputSchema }),
  z.strictObject({
    kind: z.literal('edit'),
    rule: ruleIDSchema,
    base: baseSchema,
    body: ruleInputSchema,
  }),
  z.strictObject({ kind: z.literal('retire'), rule: ruleIDSchema, base: baseSchema }),
  z.strictObject({ kind: z.literal('restore'), rule: ruleIDSchema, base: baseSchema }),
]);

export type ChangeInput = z.output<typeof ruleChangeSchema>;

// The same change from one flat object, because a model API shows no fields of a tool whose input is a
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
    body: ruleInputSchema
      .optional()
      .describe(
        'The whole rule as it should be. To edit one, repeat what stays the same. Leave it out to retire or restore one.',
      ),
  })
  .pipe(ruleChangeSchema);

export const changeOutputSchema = z.object({ rule: z.string(), version: z.int() });

export const changeRefusalSchema = z.discriminatedUnion('code', [
  z.object({ code: z.literal('stale'), current: z.int() }),
  z.object({ code: z.literal('missing') }),
  z.object({ code: z.literal('unchanged') }),
  z.object({ code: z.literal('damaged'), detail: z.string() }),
  unknownCallerSchema,
]);

const placeSchema = z.object({ kind: z.string(), id: z.string() });
const subjectSchema = z.object({ type: z.string(), id: z.string() });

const draftSchema = z.object({
  rule: ruleIDSchema
    .optional()
    .describe('The rule the draft would replace; leave it out for a new rule.'),
  body: ruleInputSchema,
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
    .describe("In dollars, the distribution's one currency; null when nixie doesn't know it."),
});

// What led to an action, from where it began.
export const causeSchema = z.array(subjectSchema);

const testedActionSchema = z.object({
  operation: z.string(),
  askedBy: z
    .string()
    .min(1)
    .describe(
      'Who runs the action: an agentID, a caller that system takes, such as host, or you for your user.',
    ),
  input: z.record(z.string(), z.unknown()),
  cause: causeSchema.optional(),
  impact: testedImpactSchema,
});

export const testInputSchema = z.object({
  draft: draftSchema.describe('The rule change to try without saving it.'),
  action: testedActionSchema.describe('The action to test against the current and proposed rules.'),
});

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
