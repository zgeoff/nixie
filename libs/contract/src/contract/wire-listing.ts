import { z } from 'zod';

const jsonSchema = z.record(z.string(), z.unknown());

// One operation your capability reaches. The schemas are JSON Schema with meaning annotations, such
// as { meaning: 'id', subjectType } or { meaning: 'time' }; a client decides how each looks.
export const wireListing = z.object({
  operation: z.string(),
  description: z.string(),
  input: jsonSchema,
  output: jsonSchema,
  refusal: jsonSchema.nullable(),
  effects: z.array(z.string()).readonly(),
});
