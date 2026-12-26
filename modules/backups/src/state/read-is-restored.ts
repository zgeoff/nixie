import type { ReadTx } from '@heynixie/kernel';
import type { BackupsScope } from '../types.ts';

// Whether nixie came back from a backup and waits for the user to resume it.
export async function readIsRestored(
  tx: Pick<ReadTx<BackupsScope>, 'readHolds'>,
): Promise<boolean> {
  const holds = await tx.readHolds();

  return holds.some((hold) => hold.reason.kind === 'restored');
}
