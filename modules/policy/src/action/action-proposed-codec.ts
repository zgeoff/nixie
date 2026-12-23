import { defineRecordCodec } from '@heynixie/log/records';
import { z } from 'zod';
import { ruleContextSchema } from '../rule/rule-contexts';
import { ruleSources } from '../rule/rule-sources';
import { storedEffectNames } from '../utils/effect-names';

const ruleSchema = z.object({ hash: z.string() });

const conditionErrorSchema = z.object({
  ruleID: z.string(),
  revision: z.number(),
  code: z.string(),
});

export const actionProposedCodec = defineRecordCodec(
  'policy.action_proposed',
  z.object({
    proposalID: z.string(),
    shortID: z.string(),
    callSequence: z.number(),
    tool: z.string(),
    effects: z.enum(storedEffectNames).array(),
    actionHash: z.string(),
    cause: z.enum([
      'direct_request',
      'repeat',
      'outside_steering',
      'always_ask',
      'ask_rule',
      'no_rule',
      'condition_error',
    ]),

    // The fields below came after the first release, so a record without them reads as routine, with
    // no rule, no task and the default lapse.
    riskClass: z.enum(['routine', 'always_ask', 'lifting']).exactOptional(),
    rule: ruleSchema.nullable().exactOptional(),
    taskID: z.string().nullable().exactOptional(),
    lapsesAt: z.number().exactOptional(),
    deadlineAt: z.number().nullable().exactOptional(),

    // Only an ask with the cause no_rule holds the facts below, and a record without them never
    // joins a gap group. None is a destination or an argument value.
    groupHash: z.string().exactOptional(),
    context: ruleContextSchema.exactOptional(),
    definitionID: z.string().nullable().exactOptional(),
    sources: z.enum(ruleSources).array().exactOptional(),
    content: z.string().array().exactOptional(),

    // What the action hash covers beyond the tool, its input, its destinations and its deadline, kept
    // so that an approval rebuilds the same hash: the URL the call expects, or the window it expects as JSON text.
    expectURL: z.string().exactOptional(),
    expectWindow: z.string().exactOptional(),

    // The tool name that the action hash covers, on a record that a rename moved to a new name
    // after the hash was made, so that an approval rebuilds the same hash.
    hashedTool: z.string().exactOptional(),

    // the action a reopening proposal asks about, when it is not the proposal's own ID
    actionID: z.string().exactOptional(),

    // the step that made the call
    stepKey: z.string().exactOptional(),

    // Whether the task's step runs the action once approved. A record written before this field
    // leaves the choice to the call's effects.
    runsInStep: z.boolean().exactOptional(),

    // Only a record written before lifts went holds it: the budget that caused the ask, the amount
    // and its reset, as the owner read them
    budgetReached: z.string().exactOptional(),

    // the rules whose condition errored on the call, each with the library's error code
    conditionErrors: conditionErrorSchema.array().exactOptional(),
  }),
);
