import { settingsFor } from '@heynixie/settings';
import { z } from 'zod';
import type { ChatTables } from '../chat/types.ts';
import { WAKE_LIMIT_TIMES } from './constants.ts';

export const wakeLimitSettings = settingsFor<ChatTables>()({
  owner: 'conversation',
  type: 'wake-limit',
  schema: z.object({
    times: WAKE_LIMIT_TIMES.nullable(),
    isImportedDamaged: z.boolean(),
    isSetAgain: z.boolean(),
  }),
  defaults: { times: null, isImportedDamaged: false, isSetAgain: false },
});
