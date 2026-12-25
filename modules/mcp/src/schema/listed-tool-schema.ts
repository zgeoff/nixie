import { z } from 'zod';
import { jsonObjectSchema } from './json-object-schema.ts';

// What nixie keeps of each tool that a server lists.
export const listedToolSchema = z.object({
  name: z.string(),
  description: z.string(),

  // The server's own JSON Schema for the input.
  inputSchema: jsonObjectSchema,

  // The server's own JSON Schema for the data it answers with, or null for a tool that names none.
  outputSchema: jsonObjectSchema.nullable(),
  isReadOnly: z.boolean(),

  // The hints say that it destroys nothing.
  isUndoable: z.boolean(),

  // A hint is neither true nor false, so nixie offers the tool only once the user corrects it.
  hasOddHints: z.boolean(),
});
