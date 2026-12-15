import { z } from 'zod';
import { budgetIDPattern } from '../budget/budget-id-pattern';
import { effectNames, storedEffectNames } from '../utils/effect-names';
import { destinationPatternSchema, ruleDestinationSchema } from './destination-pattern-schema';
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

const taskIDsSchema = z.array(z.string().min(1)).min(1);

// A lift no longer lets a purchase through. A rule that an older release stored may still hold one,
// and an allow rule that does matches nothing.
const liftSchema = z
  .strictObject({
    perAction: z.number().positive(),
    budget: z.string().regex(budgetIDPattern),
  })
  .meta({ deprecated: true, description: 'A field that no longer takes effect' });

// The fields that say which calls a rule matches. An except block holds only these.
const matchFields = {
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
  tasks: taskIDsSchema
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
    .array(ruleDestinationSchema)
    .min(1)
    .optional()
    .describe(
      'The destinations the rule matches, such as sam@example.org, *@example.org or ' +
        '*.example.org, or a keyword: @known for places marked known, @owner for places marked self, ' +
        "@assistant for the assistant's mailbox, " +
        'and @task for the destinations of the task definition that makes the call. An allow ' +
        'rule covers a call only when every destination it declares matches. Leave it out to ' +
        'match any destination.',
    ),
  sources: z
    .array(z.enum(ruleSources))
    .min(1)
    .optional()
    .describe(
      "Where the call's content came from: owner for text typed into the conversation, " +
        'outside any pasted part, own_data for stored personal data, task for the work of a ' +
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
};

// The fields of an except block, before the check that it holds one. A mandate extends it to name
// vault groups by name.
export const ruleExceptFieldsSchema = z.strictObject(matchFields);

export const ruleExceptBlockSchema = ruleExceptFieldsSchema
  .refine((block) => isBlockHeld(block), {
    message: 'an except block needs at least one field, or it would skip every call',
  })
  .meta({ minProperties: 1 })
  .describe(
    'Calls the rule skips. A block matches a call when all its fields match. On an ask or a ' +
      'deny rule, a block skips a call only when it covers the call whole, the way an allow ' +
      'rule would; on an allow rule, a block skips a call that it catches in part, the way an ' +
      'ask rule would.',
  );

export const ruleObjectSchema = z.strictObject({
  outcome: z
    .enum(['allow', 'ask', 'deny'])
    .describe('allow lets a matching call through, ask asks first, and deny refuses it.'),
  ...matchFields,
  except: z
    .array(ruleExceptBlockSchema)
    .min(1)
    .optional()
    .describe(
      "Blocks of calls the rule skips, each in the rule's own match fields, such as " +
        '[{"tasks": ["tidy-downloads"], "tools": ["files.delete"]}]. The rule matches no call ' +
        'that one of its blocks matches. Leave it out to skip none.',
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
        'context, task (the task definition ID of a task run, or "" outside one), args (the call input, without each argument the tool declares ' +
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
  .refine(hasMandateExpiry, {
    message: 'a mandate rule needs expires',
    path: ['expires'],
  })
  .meta({ dependentRequired: { mandate: ['expires'] } });

const storedEffects = z.array(z.enum(storedEffectNames)).min(1).optional();
const storedBlock = ruleExceptFieldsSchema.extend({ effects: storedEffects }).refine(isBlockHeld);

// Only the record readers accept retired effects, including inside exceptions.
export const storedRuleBodySchema = ruleObjectSchema
  .extend({ effects: storedEffects, except: z.array(storedBlock).min(1).optional() })
  .refine(hasMandateExpiry);

type MandateFields = Pick<z.output<typeof ruleObjectSchema>, 'mandate' | 'expires'>;

function hasMandateExpiry(rule: MandateFields): boolean {
  return rule.mandate === undefined || rule.expires !== undefined;
}

// True when an except block holds at least one field.
export function isBlockHeld(block: Readonly<Record<string, unknown>>): boolean {
  return Object.values(block).some((value) => value !== undefined);
}
