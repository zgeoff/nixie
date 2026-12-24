import { settingsFor } from '@heynixie/settings';
import { z } from 'zod';
import type { SpendingTables } from '../types.ts';

const limit = z.int().nonnegative().nullable().exactOptional();

const spendingValuesSchema = z.object({
  // What the user set, by tool and period, in millionths of a dollar. A period that isn't here
  // follows the app's list.
  allowances: z.record(z.string(), z.strictObject({ day: limit, week: limit, month: limit })),

  // The second currency that figures show in, or null for dollars alone.
  showIn: z.string().nullable(),
});

export const spendingSettings = settingsFor<SpendingTables>()({
  owner: 'spending',
  type: 'settings',
  schema: spendingValuesSchema,
  defaults: { allowances: {}, showIn: null },
});
