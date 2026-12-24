import type { WriteTx } from '@heynixie/kernel';
import { COMPUTER_KINDS, DESKTOP_SUBJECT_TYPE } from '../constants.ts';
import { readControl } from '../state/read-control.ts';
import type { ComputerScope } from '../types.ts';

export interface DesktopRef {
  readonly type: 'computer.desktop';
  readonly id: string;
}

// The desktop's subject, named now when nothing opened the desktop yet.
export async function requireDesktop(tx: WriteTx<ComputerScope>): Promise<DesktopRef> {
  const control = await readControl(tx);

  if (control !== null) {
    return { type: DESKTOP_SUBJECT_TYPE, id: control.desktop_id };
  }

  const desktop = tx.newSubject(DESKTOP_SUBJECT_TYPE);

  await tx.append({ kind: COMPUTER_KINDS.filesChanged, subject: desktop });

  return desktop;
}
