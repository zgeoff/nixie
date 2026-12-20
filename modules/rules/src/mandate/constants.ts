import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { mandateRuleSchema } from '../schema/rule-body-schema.ts';

export const PROPOSE_MANDATE_OPERATION = 'rules.propose-mandate';
export const MANDATE_RULE_WRITTEN_KIND = 'rules.mandate-rule-written';

// v1's default for the longest mandate, which a distribution may change.
export const DEFAULT_MAX_MANDATE_HOURS = 24;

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
  expires: z.iso
    .datetime({ offset: true })
    .optional()
    .describe(
      'When the mandate ends, as an ISO 8601 date and time with an offset, such as 2026-12-03T18:00:00+00:00. Leave it out to end it at the next midnight, which is refused when it falls past the longest mandate allowed.',
    ),
});

export const mandateRefusalSchema = z.object({
  code: z.enum(['invalid_condition', 'expires_past', 'expires_beyond_max']),
  message: z.string(),
});

const conditionWordsSchema = z.object({ note: z.string(), words: z.string(), cel: z.string() });

const ruleWordsSchema = z.object({
  words: z.string(),

  // only for a rule with a condition
  condition: conditionWordsSchema.optional(),
});

const writtenRuleSchema = ruleWordsSchema.extend({ rule: z.string() });

export const proposeMandateOutputSchema = z.object({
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
  mandate: z.string(),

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

  // left out for a rule of a mandate whose proposal a forget erased, since the name is its title
  name: z.string().optional(),
  ruling: standingRulingSchema,
});

export const listStandingOutputSchema = z.object({
  mandates: z.array(listedMandateSchema),
  rules: z.array(standingRuleSchema),
});
