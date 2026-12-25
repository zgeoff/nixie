import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { READS_TASKS } from '../constants.ts';
import { tasksSettings } from '../settings/tasks-settings.ts';
import type { TasksScope } from '../types.ts';
import { limitSettingsView } from './limit-settings-view.ts';

const readLimitsOutput = z.object({ limits: limitSettingsView, version: z.int() });
const inputSchema = z.strictObject({});

// The owner's limits for task runs, with the settings version a change is made from. The
// distribution gives it to the owner's own client and to no model surface.
export function buildReadLimits(): Operation<
  TasksScope,
  Record<string, never>,
  z.infer<typeof readLimitsOutput>
> {
  return {
    description:
      'Returns the default and the most each task run may use, in turns and in dollars, and the ' +
      'version of these limits. A null limit is no limit.',
    input: inputSchema,
    output: readLimitsOutput,
    impact: () => READS_TASKS,
    describe: () => ({
      sentence: 'Read the task limits',
      fields: [],
    }),
    apply: async (tx) => {
      const read = await tasksSettings.read(tx);

      return done({ limits: read.values.limits, version: read.version });
    },
  };
}
