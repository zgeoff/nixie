import type { ReadTx } from '@heynixie/kernel';
import { readHeldItems } from '@heynixie/versions';
import type { HeldItem, HeldQuery } from '@heynixie/versions';
import type { MomentParts, MomentScope } from '../types.ts';

// The moments within reach, by their ID. Left out, the IDs are those of every moment.
export async function readHeldMoments(
  tx: ReadTx<MomentScope>,
  parts: Pick<MomentParts, 'items'>,
  asker: HeldQuery,
  momentIDs?: readonly string[],
): Promise<ReadonlyMap<string, HeldItem>> {
  const owners = await parts.items.readOwners(tx, momentIDs);

  return readHeldItems(tx.wired, owners, asker);
}
