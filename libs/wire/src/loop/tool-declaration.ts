import { z } from 'zod';
import { jsonObjectSchema } from './json-object';

export const toolDeclarationSchema = z.object({
  name: z.string(),
  description: z.string(),
  inputSchema: jsonObjectSchema,
});

export type ToolDeclaration = z.output<typeof toolDeclarationSchema>;
