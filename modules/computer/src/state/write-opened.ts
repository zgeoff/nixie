import type { WriteTx } from '@heynixie/kernel';
import { COMPUTER_KINDS, DESKTOP_SUBJECT_TYPE } from '../constants.ts';
import type { ComputerScope } from '../types.ts';
import { readControl } from './read-control.ts';

export interface OpenedNote {
  readonly actionID: string;

  readonly isNewDisk: boolean;
}

// The desktop keeps its opening even if the action or thread is forgotten.
export async function writeOpened(
  tx: WriteTx<ComputerScope>,
  note: OpenedNote,
): Promise<{ readonly type: 'computer.desktop'; readonly id: string }> {
  const control = await readControl(tx);

  const desktop =
    control === null
      ? tx.newSubject(DESKTOP_SUBJECT_TYPE)
      : ({ type: DESKTOP_SUBJECT_TYPE, id: control.desktop_id } as const);

  await tx.append({
    kind: COMPUTER_KINDS.opened,
    subject: desktop,

    clear: { action: note.actionID, isNewDisk: note.isNewDisk },
  });

  return desktop;
}
