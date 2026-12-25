import type { WriteTx } from '@heynixie/kernel';
import { readSitesToClear } from '../state/read-sites-to-clear.ts';
import type { ComputerScope } from '../types.ts';
import type { DesktopFacts, DesktopRun } from './types.ts';

// What a connection to the guest needs of the store. Every connection of one start of nixie gives the
// same name for it.
export async function readDesktopFacts(
  tx: WriteTx<ComputerScope>,
  run: DesktopRun,
): Promise<DesktopFacts> {
  const noted = await readSitesToClear(tx);

  run.id ??= tx.newID();

  return { nixie: run.id, origins: noted.origins, clearingIDs: noted.clearingIDs };
}
