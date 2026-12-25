import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { ruleWordsSchema } from '../schema/constants.ts';
import { mandateRuleSchema, ruleBodySchema } from '../schema/rule-body-schema.ts';

export const PROPOSE_MANDATE_OPERATION = 'rules.propose-mandate';
export const MANDATE_RULE_WRITTEN_KIND = 'rules.mandate-rule-written';
export const MANDATE_OPENED_KIND = 'rules.mandate-opened';
export const MANDATE_ENDED_KIND = 'rules.mandate-ended';

// How many mandates the list shows, and how many proposals it reads to find them, since other
// callers' proposals and those that never reached a card share the operation.
export const MANDATE_LIST_LIMIT = 50;
export const MANDATE_READ_LIMIT = 500;

export const mandateInputSchema = z.strictObject({
  title: z
    .string()
    .min(1)
    .max(120)
    .describe(
      'A label for the card, up to 120 characters, such as "Calendar invites today". It is never part of a rule.',
    ),
  rules: z
    .array(mandateRuleSchema)
    .min(1)
    .max(10)
    .describe(
      'From 1 to 10 allow rules. A rule matches a call when every field it gives matches, such as {"ruling": "allow", "effects": ["notebook.write"]}.',
    ),
  until: field.time().exactOptional(),
});

const invalidConditionSchema = z.object({
  code: z.literal('invalid_condition'),
  message: z.string(),
  faults: z.array(z.string()),
});

// message is for the caller that can propose again, such as the assistant. A page words the rest itself.
export const mandateRefusalSchema = z.discriminatedUnion('code', [
  invalidConditionSchema,
  z.object({ code: z.literal('expires_past'), message: z.string(), nowMs: field.time() }),
  z.object({
    code: z.literal('expires_beyond_max'),
    message: z.string(),
    maxHours: z.number(),
    latestAtMs: field.time(),
  }),
  z.object({ code: z.literal('zone_unknown'), message: z.string() }),
]);

const writtenRuleSchema = ruleWordsSchema.extend({ rule: z.string() });

export const proposeMandateOutputSchema = z.object({
  mandate: z.string(),
  expiresAtMs: field.time(),
  rules: z.array(writtenRuleSchema),
});

export const mandateStateSchema = z.enum([
  'pending',
  'active',
  'rejected',
  'lapsed',
  'ended',
  'expired',
]);

const listedMandateSchema = z.object({
  // the mandate's short ID; null until you approve it
  mandate: z.string().nullable(),

  // the card's short ID, which the proposal gave the caller; null if it never went on a card
  proposal: z.string().nullable(),

  // null once a forget erased what the proposal said
  title: z.string().nullable(),
  state: mandateStateSchema,
  expiresAtMs: field.time().nullable(),
  rules: z.array(ruleWordsSchema),
});

const standingRulingSchema = z.enum(['allow', 'ask']);

const standingRuleSchema = ruleWordsSchema.extend({
  rule: z.string(),

  name: z.string(),
  ruling: standingRulingSchema,

  // what an edit of the rule starts from
  version: z.int(),
  body: ruleBodySchema,
});

export const endMandateInputSchema = z.object({
  mandate: z.string().min(1).describe("The mandate's short ID, such as man_4k2."),
});

export const endMandateOutputSchema = z.object({
  retired: z.array(z.string()),

  // the rules you changed since, which stay in force, and any that can't be read
  kept: z.array(z.string()),
});

export const endMandateRefusalSchema = z.object({ code: z.enum(['missing', 'ended']) });

export const listStandingOutputSchema = z.object({
  mandates: z.array(listedMandateSchema),
  rules: z.array(standingRuleSchema),
});
