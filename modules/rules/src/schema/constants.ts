import { z } from 'zod';
import { ruleBodySchema } from './rule-body-schema.ts';

export const ruleIDSchema = z.string().min(1).describe("The rule's short ID, such as u3.");
const ruleStateSchema = z.enum(['active', 'retired']);

export const listInputSchema = z.object({ state: z.enum(['active', 'retired', 'any']).optional() });

const listedRuleSchema = z.object({
  rule: z.string(),
  item: z.string(),
  version: z.int(),
  state: ruleStateSchema,
  atMs: z.int(),
  body: ruleBodySchema.nullable(),
  issues: z.array(z.string()),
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

export const changeInputSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('write'), body: ruleBodySchema }),
  z.object({ kind: z.literal('edit'), rule: ruleIDSchema, base: z.int(), body: ruleBodySchema }),
  z.object({ kind: z.literal('retire'), rule: ruleIDSchema, base: z.int() }),
  z.object({ kind: z.literal('restore'), rule: ruleIDSchema, base: z.int() }),
]);

export type ChangeInput = z.output<typeof changeInputSchema>;

export const changeOutputSchema = z.object({ rule: z.string(), version: z.int() });

export const changeRefusalSchema = z.discriminatedUnion('code', [
  z.object({ code: z.literal('stale'), current: z.int() }),
  z.object({ code: z.literal('missing') }),
  z.object({ code: z.literal('unchanged') }),
  z.object({ code: z.literal('damaged'), detail: z.string() }),
]);

const placeSchema = z.object({ kind: z.string(), id: z.string() });
const subjectSchema = z.object({ type: z.string(), id: z.string() });

export const proposeAlwaysInputSchema = z.object({
  operation: z.string(),
  actorID: z.string(),
  input: z.record(z.string(), z.unknown()),
  destinations: z.array(placeSchema),

  // what the one action did and used; left out, the rule covers all the operation declares
  effects: z.array(z.string()).optional(),
  uses: z.array(subjectSchema).optional(),
});

export const proposeAlwaysOutputSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('rule'), body: ruleBodySchema }),
  z.object({ kind: z.literal('none'), reason: z.string() }),
]);

export const proposeJobInputSchema = z.object({
  job: subjectSchema,
  runType: z.string(),
  actorID: z.string(),
  operations: z.array(z.string()).min(1),
});

// each change is a rules.change input to act as it is
export const proposeJobOutputSchema = z.object({
  changes: z.array(changeInputSchema),
  mayStillAsk: z.array(z.string()),
  refused: z.array(z.string()),
});

const draftSchema = z.object({
  rule: ruleIDSchema
    .optional()
    .describe('The rule the draft would replace; leave it out for a new rule.'),
  body: ruleBodySchema,
});

const testedImpactSchema = z.object({
  changesData: z.boolean(),
  undoable: z.boolean(),
  widensAccess: z.boolean(),
  destinations: z.array(placeSchema),
  effects: z.array(z.string()).optional(),
  uses: z.array(subjectSchema).optional(),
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
  draft: testedRulingSchema,
  issues: z.array(z.string()),
});
