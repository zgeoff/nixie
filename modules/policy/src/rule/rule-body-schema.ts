import { z } from 'zod';
import { budgetIDPattern } from '../budget/budget-id-pattern';
import { effectNames } from '../utils/effect-names';
import { destinationPatternSchema } from './destination-pattern-schema';
import { ruleContextSchema } from './rule-contexts';
import { ruleIDPattern } from './rule-id-pattern';
import { ruleSources } from './rule-sources';

const argumentPathSchema = z
  .string()
  .regex(/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/u, 'an argument path is names joined by dots')
  .describe('The argument the check reads, such as subject or to.address.');

const scalarSchema = z.union([z.string(), z.number(), z.boolean()]);

const checkPatternSchema = z
  .string()
  .min(1)
  .describe(
    'Exact text, or a pattern whose only wildcard is *, which matches any run of text, such ' +
      'as *@example.org.',
  );

const checkSchema = z
  .discriminatedUnion('op', [
    z.strictObject({
      arg: argumentPathSchema,
      op: z.literal('eq').describe('eq passes when the argument equals the value.'),
      value: scalarSchema.describe('The value the argument must equal, such as self.'),
    }),
    z.strictObject({
      arg: argumentPathSchema,
      op: z.literal('in').describe('in passes when the argument is one of the values.'),
      value: z
        .array(scalarSchema)
        .min(1)
        .describe('The values the argument may take, such as ["owner", "self"].'),
    }),
    z.strictObject({
      arg: argumentPathSchema,
      op: z.literal('matches').describe('matches passes when the argument fits the pattern.'),
      value: checkPatternSchema,
    }),
  ])
  .describe('One check on an argument of the call, which the rule needs to pass.');

export const definitionIDsSchema = z.array(z.string().min(1)).min(1);

const liftSchema = z
  .strictObject({
    perAction: z.number().positive().describe('The most one call may cost, in dollars'),
    budget: z.string().regex(budgetIDPattern).describe('The ID of a budget that counts spend'),
  })
  .describe('Lets a purchase through without asking, within one call cap and a budget');

export const ruleObjectSchema = z.strictObject({
  outcome: z
    .enum(['allow', 'ask', 'deny'])
    .describe('allow lets a matching call through, ask asks first, and deny refuses it.'),
  tools: z
    .array(destinationPatternSchema)
    .min(1)
    .optional()
    .describe(
      'The tools the rule matches, by name, such as mail.send, by a pattern, such as mail.*, ' +
        'or by a tool variant, such as task.start/sandbox. Leave it out to match any tool.',
    ),
  effects: z
    .array(z.enum(effectNames))
    .min(1)
    .optional()
    .describe(
      'The effects the rule matches, of those a tool declares, such as send or memory_write. ' +
        'Leave it out to match any effect.',
    ),
  contexts: z
    .array(ruleContextSchema)
    .min(1)
    .optional()
    .describe(
      'Where the call runs: conversation, task for a started task or a task run of a ' +
        'definition, or another context a feature adds, such as coding. Leave it out to match ' +
        'any context.',
    ),
  definitions: definitionIDsSchema
    .optional()
    .describe(
      'Task definition IDs, such as garden-plan, so the rule matches a task run of one of them. ' +
        'Leave it out to match any task.',
    ),
  checks: z
    .array(checkSchema)
    .min(1)
    .optional()
    .describe(
      'Checks on the call arguments, all of which must pass, such as ' +
        '[{"arg": "subject", "op": "eq", "value": "self"}]. Leave it out to check none.',
    ),
  destinations: z
    .array(destinationPatternSchema)
    .min(1)
    .optional()
    .describe(
      'The destinations the rule matches, such as sam@example.org or *.example.org. A pattern ' +
        'never gives a mail address permission, so name each address. Leave it out to match ' +
        'any destination.',
    ),
  sources: z
    .array(z.enum(ruleSources))
    .min(1)
    .optional()
    .describe(
      "Where the call's content came from: owner for text typed into the conversation, " +
        'outside any pasted part, own_data for stored data of your own, task for the work of a ' +
        'task, or outside for anything else. Leave it out to match any source.',
    ),
  vaultGroups: z
    .array(z.string().min(1))
    .min(1)
    .optional()
    .describe(
      'The short IDs of vault groups, so the rule matches only a call on an entry that sits in ' +
        'one of them. A mandate names each group by its name, and nixie stores its short ID. ' +
        'Leave it out to match any entry.',
    ),
  expires: z.iso.datetime({ offset: true }).optional(),
  mandate: z.string().regex(ruleIDPattern).optional(),
  lift: liftSchema.optional(),
  cel: z
    .string()
    .min(1)
    .optional()
    .describe(
      'A CEL condition the call must meet, which needs a note. It reads tool, effects, ' +
        'context, definition, args (the call input, without each argument the tool declares ' +
        'as content), ' +
        'destinations, sources and now. It may use comparisons, && || !, in, size, has, ' +
        'startsWith, endsWith, contains, lowerAscii, exists and all on a list, and getHours, ' +
        'getMinutes, getDayOfWeek, getDate, getMonth and getFullYear with a zone, such as ' +
        'now.getHours("Europe/London") < 17. A condition that reads a missing argument errors: ' +
        'an allow rule then does not match, an ask rule matches, and a deny rule makes the ' +
        'call ask. Leave it out for no condition.',
    ),
  note: z
    .string()
    .min(1)
    .optional()
    .describe(
      'What the rule or its condition means, in a sentence, such as "Only before 5pm". A rule ' +
        'with cel needs one.',
    ),
});

export const ruleBodySchema = ruleObjectSchema
  .refine((rule) => rule.mandate === undefined || rule.expires !== undefined, {
    message: 'a mandate rule needs expires',
    path: ['expires'],
  })
  .refine((rule) => rule.lift === undefined || rule.outcome === 'allow', {
    message: 'a lift is valid only on an allow rule',
    path: ['lift'],
  })
  .meta({ dependentRequired: { mandate: ['expires'] } });
