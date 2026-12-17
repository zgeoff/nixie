import { settingsFor } from '@heynixie/settings';
import { z } from 'zod';
import type { TasksTables } from '../types.ts';

const meterLimitsSchema = z.object({
  turns: z.int().positive().nullable(),
  dollars: z.number().positive().nullable(),
});

const tasksValuesSchema = z.object({
  limits: z.object({ default: meterLimitsSchema, max: meterLimitsSchema }),
});

// Each meter is unlimited until the owner sets it.
const defaults: z.output<typeof tasksValuesSchema> = {
  limits: {
    default: { turns: null, dollars: null },
    max: { turns: null, dollars: null },
  },
};

// The limits are one key, so a change writes the defaults and maxes together and a default is
// never checked against a max from another change.
export const tasksSettings = settingsFor<TasksTables>()({
  owner: 'tasks',
  type: 'settings',
  schema: tasksValuesSchema,
  defaults,
});
