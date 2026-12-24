import { z } from 'zod';
import { TASK_MODEL_NAME_PATTERN } from '../constants.ts';

const nameSchema = z.string().regex(TASK_MODEL_NAME_PATTERN);

const choiceSchema = z.object({
  provider: z.string().min(1),
  model: z.string().min(1),
  effort: z.string().min(1),
  cacheFor: z.enum(['minutes', 'hour']).exactOptional(),
  upstream: z.string().min(1).exactOptional(),
});

const taskModelSchema = z.object({
  choice: choiceSchema,
  about: z.string(),
  asksFirst: z.boolean(),
});

const choicesSchema = z.object({
  conversation: choiceSchema.nullable(),
  task: choiceSchema.nullable(),
  small: choiceSchema.nullable(),
  taskModels: z.record(nameSchema, taskModelSchema),
});

const untilSchema = z.object({ untilMs: z.int().nonnegative() });

export const modelsValuesSchema = z.object({
  // null until the user first chooses.
  choices: choicesSchema.nullable(),

  // Whether each request leaves a copy: always, until a time, or null for never.
  keepCopies: z.union([z.literal('always'), untilSchema]).nullable(),
});
