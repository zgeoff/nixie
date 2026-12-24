import { z } from 'zod';

const blockSchema = z.object({
  type: z.string(),
  text: z.string().optional(),
  data: z.string().optional(),
});

// What nixie reads of a server's answer to a call.
export const toolResultSchema = z.object({
  resultType: z.string().optional(),
  content: z.array(blockSchema).default([]),
  structuredContent: z.json().optional(),
  isError: z.boolean().optional(),
});
