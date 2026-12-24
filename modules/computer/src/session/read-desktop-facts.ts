import type { WriteTx } from '@heynixie/kernel';
import { readControl } from '../state/read-control.ts';
import { readSitesToClear } from '../state/read-sites-to-clear.ts';
import type { ComputerScope } from '../types.ts';
import type { DesktopFacts, DesktopRun } from './types.ts';

// What a connection to the guest needs of the store. Every connection of one start of nixie gives the
// same name for it.
export async function readDesktopFacts(
  tx: WriteTx<ComputerScope>,
  run: DesktopRun,
): Promise<DesktopFacts> {
  const control = await readControl(tx);
  const noted = await readSitesToClear(tx);

  run.id ??= tx.newID();

  return {
    nixie: run.id,

    // No tab gets a name that an earlier one had, so an act on a closed tab never reaches another.
    firstTab: (control?.last_tab ?? 0) + 1,
    origins: noted.origins,
    clearingIDs: noted.clearingIDs,
  };
}
