import type { ReadTx } from '@heynixie/kernel';
import type { ComputerScope, ControlRow } from '../types.ts';

// The desktop's one row, or null until something first opened it.
export async function readControl(
  tx: Pick<ReadTx<ComputerScope>, 'db'>,
): Promise<ControlRow | null> {
  const row = await tx.db.selectFrom('computer_control').selectAll().executeTakeFirst();

  return row ?? null;
}
