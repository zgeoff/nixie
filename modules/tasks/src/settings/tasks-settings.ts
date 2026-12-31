import { settingsFor } from '@heynixie/settings';
import { z } from 'zod';
import type { TasksTables } from '../types.ts';

// The feature has no settings any more, and keeps only the released migration of their tables.
export const tasksSettings = settingsFor<TasksTables>()({
  owner: 'tasks',
  type: 'settings',
  schema: z.object({}),
  defaults: {},
});
