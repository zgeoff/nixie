import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { ruleBodySchema, ruleInputSchema } from '../schema/rule-body-schema.ts';

export const SUGGEST_OPERATION = 'rules.suggest';
export const ANSWER_KEPT_KIND = 'rules.answer-kept';
export const SUGGESTION_MADE_KIND = 'rules.suggestion-made';
export const SUGGESTION_ENDED_KIND = 'rules.suggestion-ended';
export const DAY_MS = 24 * 60 * 60 * 1000;

// How often the words of answers that no longer count are dropped.
export const DROP_EVERY_MS = 60 * 60 * 1000;

// How many of its own newest actions the round reads to find what became of the open suggestions.
export const SUGGEST_READ_LIMIT = 500;
const actorSchema = z.object({ id: z.string(), label: z.string() });

const placeSchema = z.object({
  kind: z.string(),
  id: z.string(),
  within: z.string().exactOptional(),
});

const placesSchema = z.array(placeSchema);
const usedSchema = z.object({ type: z.string(), id: z.string() });
const scalarSchema = z.union([z.string(), z.number(), z.boolean()]);

const changeSchema = z.object({
  changesData: z.boolean(),
  undoable: z.boolean(),
  widensAccess: z.boolean(),
});

// What a kept answer holds of the action it answers.
export const keptAnswerSchema = z.object({
  operation: z.string(),
  effects: z.array(z.string()),
  actor: actorSchema,
  causeTypes: z.array(z.string()),
  change: changeSchema,
  destinations: placesSchema,
  contacts: z.union([z.literal('any'), placesSchema]),

  // by short ID
  uses: z.array(usedSchema),

  // null for an unknown price
  price: z.number().nullable().exactOptional(),

  // each argument that isn't free text, a list or an object
  args: z.record(z.string(), scalarSchema),
});

const countedAnswerSchema = z.object({ answerID: z.string(), atMs: z.int() });

// What a suggestion holds: the rule, and the kept answers it counts.
export const madeSuggestionSchema = z.object({
  // what makes later answers alike to the ones it counts
  alikeKey: z.string(),
  body: ruleBodySchema,
  actor: actorSchema,
  anyArguments: z.array(z.string()),
  answers: z.array(countedAnswerSchema),
});

export const suggestInputSchema = z.object({
  suggestionID: field.id('rules.suggestion'),
  body: ruleInputSchema,

  // when you gave each approval
  approvals: z.array(field.time()),
});
