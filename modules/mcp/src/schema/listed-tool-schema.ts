import { z } from 'zod';
import { jsonObjectSchema } from './json-object-schema.ts';

// What nixie keeps of each tool that a server lists.
export const listedToolSchema = z.object({
  name: z.string(),
  description: z.string(),

  // The server's own JSON Schema for the input.
  inputSchema: jsonObjectSchema,
  isReadOnly: z.boolean(),
});
