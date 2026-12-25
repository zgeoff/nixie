import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_TASKS } from '../constants.ts';
import { readWakeLimit } from '../settings/read-wake-limit.ts';
import type { TasksScope } from '../types.ts';

const readWakeLimitOutput = z.object({
  times: z.int(),

  // Whether what was set can't be read, so that times is the default until it is set again.
  isDamaged: z.boolean(),
});

// The distribution gives it to the user's own client and to no model.
export function buildReadWakeLimit(): Operation<
  TasksScope,
  Record<string, never>,
  z.infer<typeof readWakeLimitOutput>
> {
  return {
    description:
      'Returns how many times in a row the conversation and tasks may wake each other. isDamaged says that the number that was set can no longer be read, so the default holds until it is set again.',
    input: z.strictObject({}),
    output: readWakeLimitOutput,
    impact: () => READS_TASKS,
    describe: () => ({
      sentence: 'Read how often in a row tasks may wake each other',
      fields: [],
    }),
    apply: async (tx) => {
      const limit = await readWakeLimit(tx);

      return done({ times: limit.times, isDamaged: limit.isDamaged });
    },
  };
}
