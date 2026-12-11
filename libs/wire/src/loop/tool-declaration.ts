import { z } from 'zod';
import { jsonObjectSchema } from './json-object';

export const toolDeclarationSchema = z.object({
  name: z.string(),
  description: z.string(),
  inputSchema: jsonObjectSchema,

  // the model reads the tool's definition only after a result loads it
  isDeferred: z.literal(true).exactOptional(),
});

export type ToolDeclaration = z.output<typeof toolDeclarationSchema>;
