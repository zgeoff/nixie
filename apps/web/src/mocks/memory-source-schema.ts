import { z } from 'zod';

// An event that a stored mock version cites; the text is what the memory view opens.
export const memorySourceSchema = z.object({
  eventID: z.int().positive(),
  isForgotten: z.boolean().default(false),
  kind: z.enum(['owner_message', 'assistant_message', 'tool_result', 'task_message']),
  task: z.string().nullable().default(null),
  text: z.string().nullable().default(null),
  tool: z.string().nullable().default(null),
});
