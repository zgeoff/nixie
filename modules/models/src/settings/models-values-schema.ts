import { z } from 'zod';

export const choiceSchema = z.object({
  provider: z.string().min(1),
  model: z.string().min(1),
  effort: z.string().min(1),
});

const keptChoiceSchema = choiceSchema.extend({ changedAtMs: z.int().nonnegative() });

// null for tasks: whatever the conversation runs on.
export const modelsValuesSchema = z.object({
  conversation: keptChoiceSchema.nullable(),
  task: keptChoiceSchema.nullable(),
});
