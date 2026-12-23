import type { KernelWriteTx } from '../../kernel-parts.ts';
import type { Attempted, SendRow, SendsDeps } from '../types.ts';
import { writeSendLost } from './write-send-lost.ts';
import { writeUnprobed } from './write-unprobed.ts';

// Records an attempt that got no answer, and picks what follows. A probe always goes first.
export async function writeSendUnknown(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  attempted: Attempted,
): Promise<void> {
  if (attempted.send.probe !== undefined) {
    await writeSendLost(ktx, deps, row);

    return;
  }

  await writeUnprobed(ktx, deps, { ...row, unknown_streak: row.unknown_streak + 1 }, attempted);
}
