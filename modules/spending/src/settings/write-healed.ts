import type { WriteTx } from '@heynixie/kernel';
import type { SpendingScope } from '../types.ts';
import { readLimits } from './read-limits.ts';
import { spendingSettings } from './spending-settings.ts';

// Takes off the marks of a loss that a start has healed, so the next loss stops the tools again.
export async function writeHealed(tx: WriteTx<SpendingScope>): Promise<void> {
  const limits = await readLimits(tx);

  if (Object.keys(limits.healed).length > 0) {
    await spendingSettings.change(tx, limits.healed);
  }
}
