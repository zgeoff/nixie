import type { WriteTx } from '@heynixie/kernel';
import { COMPUTER_KINDS, DESKTOP_SUBJECT_TYPE } from '../constants.ts';
import type { ComputerScope } from '../types.ts';
import { readControl } from './read-control.ts';

// A command that you approve for files as they were before this is refused.
export async function writeFilesChanged(tx: WriteTx<ComputerScope>): Promise<void> {
  const control = await readControl(tx);

  // A desktop that never opened holds no files.
  if (control !== null) {
    await tx.append({
      kind: COMPUTER_KINDS.filesChanged,
      subject: { type: DESKTOP_SUBJECT_TYPE, id: control.desktop_id },
    });
  }
}
