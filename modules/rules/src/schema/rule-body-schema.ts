import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { NAME_MAX_CHARS } from '../constants.ts';
import { sharedRuleFields } from './shared-rule-fields.ts';

// The callers as a saved rule holds them: each by its actor ID.
const storedCallerFields = { actors: listOf(z.string().min(1)) };

// The callers as a person or an agent writes and reads them. A plain string, so an ID of anything
// else reaches the refusal that lists the agents.
const shownCallerFields = {
  agents: listOf(z.string().min(1)).describe(
    'The agents the rule is for, by agentID, such as agn_4t9q, from agents_list or a thread. Leave it out for any caller. With system, the rule covers either one.',
  ),
  system: listOf(z.string().min(1)).describe(
    "Callers that are no agent: host for a command typed on nixie's own machine, sign-in, screen for a wall screen, and reader. With agents, the rule covers either one.",
  ),
};

// The body of a saved rule.
export const ruleBodySchema = buildBodySchema(storedCallerFields).safeExtend({
  needsReview: z.literal(true).optional(),
  implicitEffects: z.array(z.string()).optional(),
});

// The same rule as it is written and read.
export const ruleInputSchema = buildBodySchema(shownCallerFields);

// A rule a mandate proposes: an allow rule, which takes its name and its end from the mandate.
export const mandateRuleSchema = buildMandateRuleSchema(shownCallerFields);

function buildBodySchema<Callers extends z.ZodRawShape>(callers: Callers) {
  return z
    .strictObject({
      name: z.string().trim().min(1).max(NAME_MAX_CHARS),
      ruling: z.enum(['allow', 'ask', 'deny']),
      ...sharedRuleFields.match,
      ...callers,
      ...sharedRuleFields.check,
      except: listOf(buildExceptSchema(callers)),
      expiresAtMs: field.time().optional().describe('When the rule ends. Leave it out for never.'),
      ...sharedRuleFields.condition,
    })
    .refine(sharedRuleFields.noteRule.check, sharedRuleFields.noteRule.params);
}

function listOf<Item extends z.ZodType>(item: Item) {
  return z.array(item).min(1).optional();
}

function buildMandateRuleSchema<Callers extends z.ZodRawShape>(callers: Callers) {
  return z
    .strictObject({
      ruling: z
        .literal('allow')
        .describe('Always allow, because a mandate only lets calls through.'),
      ...sharedRuleFields.match,
      ...callers,
      ...sharedRuleFields.check,
      except: listOf(buildExceptSchema(callers)),
      ...sharedRuleFields.condition,
    })
    .refine(sharedRuleFields.noteRule.check, sharedRuleFields.noteRule.params);
}

function buildExceptSchema<Callers extends z.ZodRawShape>(callers: Callers) {
  return z
    .strictObject({ ...sharedRuleFields.match, ...callers, ...sharedRuleFields.check })
    .refine((block) => Object.values(block).some((value) => value !== undefined), {
      error: 'an except block needs at least one field, or it would skip every action',
    });
}
