import type { JsonValue } from '@heynixie/kernel';
import { z } from 'zod';
import { jsonObjectSchema } from './json-object-schema.ts';

const hintsSchema: z.ZodType<JsonValue> = z.json();

// What nixie keeps of each tool that a server lists.
export const listedToolSchema = z.object({
  name: z.string(),
  description: z.string(),

  // The server's own JSON Schema for the input.
  inputSchema: jsonObjectSchema,

  // The server's own JSON Schema for the data it answers with, or null for a tool that names none.
  outputSchema: jsonObjectSchema.nullable(),

  // All that the server says of how the tool behaves, as it says it, or null for nothing. The user's
  // yes to a call is about this too.
  hints: hintsSchema,
  isReadOnly: z.boolean(),

  // The hints say that it destroys nothing.
  isUndoable: z.boolean(),

  // A hint is neither true nor false, so nixie offers the tool only once the user corrects it.
  hasOddHints: z.boolean(),
});
