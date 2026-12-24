import type { ReadTx } from '@heynixie/kernel';
import type { BackupsScope } from '../types.ts';

// When the copy that nixie last came back from was taken, or 0 when it never did. Up to then, the
// record holds what the copy knew, and storage may have received more since.
export async function readCopyTakenAtMs(
  tx: Pick<ReadTx<BackupsScope>, 'readHolds' | 'readPastHolds'>,
): Promise<number> {
  const holds = await tx.readHolds();
  const past = await tx.readPastHolds([], 0);

  return Math.max(
    0,
    ...holds.map((hold) => (hold.reason.kind === 'restored' ? hold.reason.takenAtMs : 0)),
    ...past.map((hold) => hold.restored?.takenAtMs ?? 0),
  );
}
