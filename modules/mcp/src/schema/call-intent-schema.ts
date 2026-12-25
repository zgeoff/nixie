import { z } from 'zod';
import { jsonObjectSchema } from './json-object-schema.ts';

// What a call keeps until it leaves.
export const callIntentSchema = z.object({
  // The tool as the user's rules and their yes were about it.
  version: z.templateLiteral([z.string(), '-', z.string()]),
  input: jsonObjectSchema,
  actionID: z.string(),
});
