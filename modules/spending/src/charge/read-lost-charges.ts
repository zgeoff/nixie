import type { ReadTx } from '@heynixie/kernel';
import { CHARGES_PROJECTION } from '../projections/charges-projection.ts';
import type { SpendingScope } from '../types.ts';

export type LostCharges =
  | { readonly kind: 'none' }

  // Some charges can't be read, and any period may hold one.
  | { readonly kind: 'unknown' }

  // Some can't be read, and none of them is dated after this date.
  | { readonly kind: 'through'; readonly date: string };

// Which charges the totals miss. Nothing is charged while they are unknown, so every one is older than
// the allowance that the user then set.
export async function readLostCharges(
  tx: ReadTx<SpendingScope>,
  lostThrough: string | null,
): Promise<LostCharges> {
  const isWhole = await tx.readIsWhole([CHARGES_PROJECTION.name]);

  if (isWhole) {
    return { kind: 'none' };
  }

  return lostThrough === null ? { kind: 'unknown' } : { kind: 'through', date: lostThrough };
}
