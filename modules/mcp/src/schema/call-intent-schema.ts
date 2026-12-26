import { z } from 'zod';
import { jsonObjectSchema } from './json-object-schema.ts';
import { toolVersionSchema } from './tool-version-schema.ts';

// What a call keeps until it leaves.
export const callIntentSchema = z.object({
  // The tool as it stood when the user's rules or their yes let the call go.
  version: toolVersionSchema,

  // What changed between the call and that yes, which the user was not told, or null for nothing.
  changed: z.enum(['address', 'tool']).nullable(),
  input: jsonObjectSchema,
  actionID: z.string(),
});
