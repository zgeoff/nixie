import { settingsFor } from '@heynixie/settings';
import { z } from 'zod';
import { DEFAULT_WAKE_LIMIT, MAX_WAKE_LIMIT } from '../constants.ts';
import type { TasksTables } from '../types.ts';

const tasksValuesSchema = z.object({
  // How many times in a row threads may wake each other.
  wakeLimit: z.int().min(1).max(MAX_WAKE_LIMIT),

  // Whether the user last set the limit while nixie missed an earlier change. What it holds is then
  // theirs again, although nixie still can't read that change.
  isSetAgain: z.boolean(),
});

export const tasksSettings = settingsFor<TasksTables>()({
  owner: 'tasks',
  type: 'settings',
  schema: tasksValuesSchema,
  defaults: { wakeLimit: DEFAULT_WAKE_LIMIT, isSetAgain: false },
});
