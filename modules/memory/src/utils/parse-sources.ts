import { z } from 'zod';
import type { MemorySource } from '../types';

export const memorySourceSchema = z.strictObject({
  eventID: z.int().positive(),
  kind: z.enum(['owner_message', 'assistant_message', 'tool_result', 'task_message']),
  tool: z.string().nullable(),
  task: z.string().nullable(),
});

const sourcesSchema = z.array(memorySourceSchema);

// The sources of a stored version. A version written before sources holds none.
export function parseSources(column: string | null): readonly MemorySource[] {
  return column === null ? [] : sourcesSchema.parse(JSON.parse(column));
}
