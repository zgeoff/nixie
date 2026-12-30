import { field, parseContact } from '@heynixie/kernel';
import type { Contact } from '@heynixie/kernel';
import { z } from 'zod';
import { NAME_MAX_CHARS } from '../constants.ts';

const NOTE_MAX_CHARS = 1000;

const effectPatternSchema = z
  .string()
  .regex(
    /^[a-z0-9*][a-z0-9*-]*\.[A-Za-z0-9._*-]+$/u,
    'an effect is a feature and a name joined by a dot, such as notebook.write, and * matches any run of text',
  )
  .describe(
    'An effect, such as notebook.write, or a pattern whose only wildcard is *, such as notebook.*.',
  );

const subjectTypeSchema = z
  .string()
  .regex(/^[a-z0-9-]+\.[a-z0-9-]+$/u, 'a subject type is a feature and a type joined by a dot');

const argumentPathSchema = z
  .string()
  .regex(/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/u, 'an argument path is names joined by dots')
  .describe(
    'The argument the check reads, such as subject or to.address. A time whose name ends in At has Ms after it here, such as dueAtMs for dueAt. Compare a time in milliseconds.',
  );

const scalarSchema = z.union([z.string(), z.number(), z.boolean()]);

const checkSchema = z
  .discriminatedUnion('op', [
    z.strictObject({ arg: argumentPathSchema, op: z.literal('eq'), value: scalarSchema }),
    z.strictObject({
      arg: argumentPathSchema,
      op: z.literal('in'),
      value: z.array(scalarSchema).min(1),
    }),
    z.strictObject({
      arg: argumentPathSchema,
      op: z.literal('matches'),
      value: z.string().min(1).describe('Exact text, or a pattern whose only wildcard is *.'),
    }),
    z.strictObject({
      arg: argumentPathSchema,
      op: z.literal('first-words'),
      value: z
        .string()
        .regex(
          /^[^\s*]+(?: [^\s*]+)*$/u,
          'the first words of a command are words with one space between',
        )
        .describe(
          'The words a command starts with, such as git status. In an allow rule it fits no text that runs a second command.',
        ),
    }),
    z
      .strictObject({ arg: argumentPathSchema, op: z.literal('left-out') })
      .describe('Passes only when the action leaves the argument out.'),
    z.strictObject({ arg: argumentPathSchema, op: z.literal('lt'), value: z.number() }),
    z.strictObject({ arg: argumentPathSchema, op: z.literal('gt'), value: z.number() }),
  ])
  .describe('One check on an argument of the action, which the rule needs to pass.');

const destinationSchema = z
  .strictObject({
    // The words of a rule print the kind bare, so free text could change what the sentence says. A
    // refine keeps the pattern out of the tool schema that the model reads.
    kind: z
      .string()
      .min(1)
      .refine((kind) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(kind), {
        error: 'a kind of place is lowercase letters, digits and hyphens, such as address',
      })
      .describe('The kind of place, such as address for an email address, or host for a site.'),
    in: z
      .array(z.string().min(1))
      .min(1)
      .optional()
      .describe(
        'The places of that kind, exact or with *, such as *@example.org, or a list by its name, such as @known. Leave it out for any. A host in an allow rule covers plain https there alone, and in an ask or a deny every way to reach it and its subdomains.',
      ),
    within: z
      .string()
      .refine((range) => isContact({ origin: 'https://range.example', within: range }), {
        error: 'a range is a network, such as 192.168.1.0/24',
      })
      .optional()
      .describe(
        'For a place of the kind origin alone: the private network its address must be in, such as 192.168.1.20/32.',
      ),
  })
  .refine((entry) => entry.within === undefined || entry.kind === 'origin', {
    error: 'only a place of the kind origin takes a range',
    path: ['within'],
  });

const priceSchema = z
  .strictObject({ atMost: z.number().optional(), over: z.number().optional() })
  .refine((price) => price.atMost !== undefined || price.over !== undefined, {
    error: 'a price needs atMost, over or both',
  })
  .describe(
    "What the action costs, in dollars. An action with no price doesn't match. A price that nixie doesn't know matches an ask or a deny rule, and never an allow rule. Inside except, it matches in an allow rule alone.",
  );

const impactSchema = z
  .strictObject({
    changesData: z.boolean().optional(),
    undoable: z.boolean().optional(),
    widensAccess: z.boolean().optional(),
    destinations: z
      .union([z.literal('none'), z.array(destinationSchema).min(1)])
      .optional()
      .describe(
        'none matches an action that reaches no place outside nixie. A list matches the places an action reaches: an allow rule covers an action only when every place fits the list.',
      ),
    price: priceSchema.optional(),
  })
  .refine((impact) => Object.values(impact).some((value) => value !== undefined), {
    error: 'an impact needs at least one field',
  });

const subjectSchema = z.strictObject({ type: subjectTypeSchema, id: z.string().min(1) });

const usedThingSchema = z.strictObject({
  type: subjectTypeSchema.describe('The type of thing, such as skills.skill.'),
  in: z
    .array(z.string().min(1))
    .min(1)
    .optional()
    .describe('The short IDs of the things. Leave it out for any thing of that type.'),
});

// The fields that say which actions a rule matches. An except block holds only these.
const matchFields = {
  effects: listOf(effectPatternSchema),
  impact: impactSchema.optional(),
  cause: listOf(subjectTypeSchema).describe(
    'The kinds of thing the action is done for, such as threads.thread for a thread. Leave it out for any.',
  ),
  subjects: listOf(subjectSchema).describe(
    'The exact things the action is done for, such as one thread. Leave it out for any.',
  ),
  uses: listOf(usedThingSchema).describe(
    'Things the action uses, such as one skill. An allow rule covers an action only when it uses a thing of a listed type, and each one of that type is listed.',
  ),
  actors: listOf(z.string().min(1)),
  checks: listOf(checkSchema),
};

export const matchFieldsSchema = z.strictObject(matchFields);

const exceptBlockSchema = matchFieldsSchema.refine(
  (block) => Object.values(block).some((value) => value !== undefined),
  { error: 'an except block needs at least one field, or it would skip every action' },
);

const conditionFields = {
  condition: z
    .string()
    .min(1)
    .optional()
    .describe('A CEL condition the action must meet, which needs a note.'),
  note: z.string().trim().min(1).max(NOTE_MAX_CHARS).optional(),
};

interface NotedCondition {
  readonly condition?: string | undefined;
  readonly note?: string | undefined;
}

const noteRule = {
  check: (rule: NotedCondition) => rule.condition === undefined || rule.note !== undefined,
  params: {
    message: 'a rule with a condition needs a note that says what the condition means',
    path: ['note'],
  },
};

export const ruleBodySchema = z
  .strictObject({
    name: z.string().trim().min(1).max(NAME_MAX_CHARS),
    ruling: z.enum(['allow', 'ask', 'deny']),
    ...matchFields,
    except: listOf(exceptBlockSchema),
    expiresAtMs: field.time().optional().describe('When the rule ends. Leave it out for never.'),
    ...conditionFields,
  })
  .refine(noteRule.check, noteRule.params);

// A rule a mandate proposes: an allow rule, which takes its name and its end from the mandate.
export const mandateRuleSchema = z
  .strictObject({
    ruling: z.literal('allow').describe('Always allow, because a mandate only lets calls through.'),
    ...matchFields,
    except: listOf(exceptBlockSchema),
    ...conditionFields,
  })
  .refine(noteRule.check, noteRule.params);

function listOf<Item extends z.ZodType>(item: Item) {
  return z.array(item).min(1).optional();
}

function isContact(contact: Contact): boolean {
  return parseContact(contact).kind === 'parsed';
}
