import { z } from 'zod';

const taskStateSchema = z.enum(['running', 'idle', 'done', 'failed', 'interrupted', 'stopped']);

const listedTaskSchema = z.object({
  taskID: z.string(),
  name: z.string().nullable(),
  state: taskStateSchema,
  tools: z.array(z.string()),
  report: z.string().nullable(),
  createdAtMs: z.int(),
  endedAtMs: z.int().nullable(),
});

// The shape tasks' list answers, read at the port, so a change there fails loudly here.
export const TASKS_LISTED_SCHEMA = z.array(listedTaskSchema);
