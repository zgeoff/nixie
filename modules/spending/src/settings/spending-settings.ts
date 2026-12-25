import { settingsFor } from '@heynixie/settings';
import { z } from 'zod';
import type { SpendingTables } from '../types.ts';

const limit = z.int().nonnegative().nullable().exactOptional();

const spendingValuesSchema = z.object({
  // What the user set, by tool and period, in millionths of a dollar. A period that isn't here
  // follows the app's list.
  allowances: z.record(z.string(), z.strictObject({ day: limit, week: limit, month: limit })),

  // Whether the user set an allowance while nixie missed an earlier change. What it holds is then theirs
  // again, although nixie still can't read that change.
  isSetAgain: z.boolean(),

  // The last date that a charge nixie can't read may carry, once the user set an allowance to go on
  // without it. null while that never happened.
  lostThrough: z.iso.date().nullable(),

  // The second currency that figures show in, or null for dollars alone.
  showIn: z.string().nullable(),
});

export const spendingSettings = settingsFor<SpendingTables>()({
  owner: 'spending',
  type: 'settings',
  schema: spendingValuesSchema,
  defaults: { allowances: {}, isSetAgain: false, lostThrough: null, showIn: null },
});
