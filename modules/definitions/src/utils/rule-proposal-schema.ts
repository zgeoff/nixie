import { budgetPeriods, storedBudgetCountsSchema } from '@heynixie/policy/budget';
import { storedEffectNames } from '@heynixie/policy/rules';
import { z } from 'zod';

const ruleSideSchema = z.object({ hash: z.string(), sentence: z.string() }).nullable();

const fieldChangeSchema = z.object({
  field: z.string(),
  before: z.string().nullable(),
  after: z.string().nullable(),
});

const budgetSideSchema = z
  .object({
    hash: z.string(),
    counts: storedBudgetCountsSchema,
    limitMicros: z.number(),
    period: z.enum(budgetPeriods),
    sentence: z.string(),
  })
  .nullable();

export const ruleProposalSchema = z.object({
  proposalID: z.string(),
  proposalHash: z.string(),
  changes: z
    .object({
      ruleID: z.string(),
      before: ruleSideSchema,
      after: ruleSideSchema,
      fields: fieldChangeSchema.array(),
    })
    .array(),

  // lifting when the change creates or widens a rule that allows an effect of the always-ask set
  riskClass: z.literal('lifting').exactOptional(),

  // effects that leave a tool, which wait for your approval as the rules do
  effectChanges: z
    .object({ tool: z.string(), remove: z.enum(storedEffectNames).array() })
    .array()
    .default([]),

  // budget limits that wait for your approval as the rules do: a raised limit, or another period
  budgetChanges: z
    .object({ budgetID: z.string(), before: budgetSideSchema, after: budgetSideSchema })
    .array()
    .default([]),
});

export type RuleProposal = z.output<typeof ruleProposalSchema>;
