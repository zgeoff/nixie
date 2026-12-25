import { settingsFor } from '@heynixie/settings';
import { z } from 'zod';
import type { SpendingTables } from '../types.ts';

const limit = z.int().positive().exactOptional();

const spendingValuesSchema = z.object({
  // What the user set, by tool and period, in millionths of a dollar. A period that isn't here
  // follows the app's list.
  allowances: z.record(z.string(), z.strictObject({ day: limit, week: limit, month: limit })),

  // Whether the user last set an allowance while nixie missed an earlier change. What it holds is then
  // theirs again, although nixie still can't read that change.
  isSetAgain: z.boolean(),
});

export const spendingSettings = settingsFor<SpendingTables>()({
  owner: 'spending',
  type: 'settings',
  schema: spendingValuesSchema,
  defaults: { allowances: {}, isSetAgain: false },
});
