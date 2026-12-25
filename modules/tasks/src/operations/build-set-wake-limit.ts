import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CHANGES_TASKS, MAX_WAKE_LIMIT } from '../constants.ts';
import { readWakeLimit } from '../settings/read-wake-limit.ts';
import { tasksSettings } from '../settings/tasks-settings.ts';
import type { TasksScope } from '../types.ts';

const setWakeLimitInput = z.strictObject({
  times: z
    .int()
    .min(1)
    .max(MAX_WAKE_LIMIT)
    .describe('How many times in a row, from 1 to 1000, such as 20.'),
});

// Holds from the next message. The distribution gives it to the user's own client and to no model, so
// no thread ever lets itself run on.
export function buildSetWakeLimit(): Operation<
  TasksScope,
  z.infer<typeof setWakeLimitInput>,
  null
> {
  return {
    description: 'Sets how many times in a row the conversation and tasks may wake each other.',
    input: setWakeLimitInput,
    output: z.null(),
    impact: () => CHANGES_TASKS,
    describe: (input) => ({
      sentence: 'Set how often in a row tasks may wake each other',
      fields: [{ label: 'Times', value: String(input.times) }],
    }),
    apply: async (tx, input) => {
      const limit = await readWakeLimit(tx);

      await tasksSettings.change(tx, {
        wakeLimit: input.times,

        // Off again once nixie reads every change, so the next one that it misses brings the default.
        isSetAgain: !limit.isWhole,
      });

      return done(null);
    },
  };
}
