import type { WriteTx } from '@heynixie/kernel';
import type { ComputerScope } from '../types.ts';
import type { DesktopRun } from './types.ts';

// The field of a result that says that the disk is new, for the first result that is written after a
// guest said so.
export function tellNewDisk(
  tx: Pick<WriteTx<ComputerScope>, 'afterCommit'>,
  run: DesktopRun,
): { readonly isNewDisk?: true } {
  if (!run.hasNewDisk) {
    return {};
  }

  tx.afterCommit(() => {
    run.hasNewDisk = false;
  });

  return { isNewDisk: true };
}
