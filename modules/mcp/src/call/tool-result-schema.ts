import { z } from 'zod';

// A part of another form costs only itself, because the tool has done its work by now.
const blockSchema = z.union([
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({ type: z.literal('image'), data: z.string() }),
  z.unknown().transform(() => ({ type: 'other' as const })),
]);

// What nixie reads of a server's answer to a call.
export const toolResultSchema = z.object({
  resultType: z.string().optional(),
  content: z.array(blockSchema).default([]),
  structuredContent: z.json().optional(),
  isError: z.boolean().optional(),
});
