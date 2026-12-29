import { z } from 'zod';
import { MODEL_NAME_PATTERN } from '../constants.ts';
import { addedModelSchema } from './added-model-schema.ts';

const nameSchema = z.string().regex(MODEL_NAME_PATTERN);

const choiceSchema = z.object({
  provider: z.string().min(1),
  model: z.string().min(1),
  effort: z.string().min(1),
  cacheFor: z.enum(['minutes', 'hour']).exactOptional(),
  upstream: z.string().min(1).exactOptional(),
});

const namedModelSchema = z.object({
  choice: choiceSchema,
  about: z.string(),
});

const choicesSchema = z.object({
  conversation: choiceSchema.nullable(),
  task: choiceSchema.nullable(),
  small: choiceSchema.nullable(),
  taskModels: z.record(nameSchema, namedModelSchema),
  agentModels: z.record(nameSchema, namedModelSchema).default({}),
});

const windowSchema = z.int().positive().nullable();

// A list, because a model's ID can be any text, and some texts are no safe key.
const addedSchema = z.array(
  z.object({ provider: z.string().min(1), id: z.string().min(1), model: addedModelSchema }),
);

const untilSchema = z.object({ untilMs: z.int().nonnegative() });

export const modelsValuesSchema = z.object({
  // null until the user first chooses.
  choices: choicesSchema.nullable(),

  // The models that the user typed in, one entry for each provider and ID.
  added: addedSchema,

  // null for the whole window of the model.
  contextWindows: z.object({ conversation: windowSchema, task: windowSchema }),

  // Whether each request leaves a copy: always, off, or until a time. null until the user first says,
  // which leaves it to the deployment.
  keepCopies: z.union([z.enum(['always', 'off']), untilSchema]).nullable(),
});
