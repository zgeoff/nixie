import { z } from 'zod';
import { EFFECTS } from './types.ts';

export const RULE_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

const DESTINATION_KEYWORDS = new Set(['@known', '@owner', '@assistant', '@task', '@self']);

const destinationSchema = z
  .string()
  .min(1)
  .refine((pattern) => !pattern.startsWith('@') || DESTINATION_KEYWORDS.has(pattern), {
    message: 'a destination that starts with @ must be @known, @owner, @assistant, @task or @self',
  });

const argumentPathSchema = z
  .string()
  .regex(/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/u, 'an argument path is names joined by dots');

const scalarSchema = z.union([z.string(), z.number(), z.boolean()]);

const checkSchema = z.discriminatedUnion('op', [
  z.strictObject({ arg: argumentPathSchema, op: z.literal('eq'), value: scalarSchema }),
  z.strictObject({
    arg: argumentPathSchema,
    op: z.literal('in'),
    value: z.array(scalarSchema).min(1),
  }),
  z.strictObject({ arg: argumentPathSchema, op: z.literal('matches'), value: z.string().min(1) }),
]);

const matchFields = {
  tools: listOf(z.string().min(1)),
  effects: listOf(z.enum(EFFECTS)),
  contexts: listOf(
    z.enum(['conversation', 'task'], {
      error: 'a context is conversation or task, the two this release runs calls in',
    }),
  ),
  tasks: listOf(z.string().min(1)),
  checks: listOf(checkSchema),
  destinations: listOf(destinationSchema),
  sources: listOf(z.string().min(1)),
  vaultGroups: listOf(z.string().min(1)),
};

const exceptBlockSchema = z
  .strictObject(matchFields)
  .refine((block) => Object.values(block).some((value) => value !== undefined), {
    message: 'an except block needs at least one field, or it would skip every call',
  });

export const ruleBodySchema = z
  .strictObject({
    outcome: z.enum(['allow', 'ask', 'deny']),
    ...matchFields,
    except: listOf(exceptBlockSchema),
    expires: z.iso.datetime({ offset: true }).optional(),
    mandate: z.string().regex(RULE_ID_PATTERN).optional(),
    cel: z.string().min(1).optional(),
    note: z.string().min(1).optional(),
  })
  .refine((rule) => rule.mandate === undefined || rule.expires !== undefined, {
    message: 'a mandate rule needs expires',
    path: ['expires'],
  });

// The fields a rule may hold. v1 read a field outside them as one a newer release added.
export const RULE_FIELD_NAMES: ReadonlySet<string> = new Set([
  'outcome',
  ...Object.keys(matchFields),
  'except',
  'expires',
  'mandate',
  'cel',
  'note',
]);

export const rulesFileSchema = z.record(z.string().regex(RULE_ID_PATTERN), ruleBodySchema);

export type RuleBody = z.output<typeof ruleBodySchema>;

function listOf<Item extends z.ZodType>(item: Item) {
  return z.array(item).min(1).optional();
}
