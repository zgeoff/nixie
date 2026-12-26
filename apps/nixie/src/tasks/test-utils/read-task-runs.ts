import { z } from 'zod';
import type { TaskHost } from './types.ts';

const run = z.looseObject({ runID: z.string() });

const RUNS = z.object({
  runs: z.array(run),
  passed: z.array(z.looseObject({})),
  cursor: z.string().nullable(),
});

export async function readTaskRuns(ctx: TaskHost, input: object = {}) {
  const read = await ctx.act('tasks.runs', input);

  return RUNS.parse(read);
}
