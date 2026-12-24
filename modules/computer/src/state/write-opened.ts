import type { WriteTx } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import { COMPUTER_KINDS, DESKTOP_SUBJECT_TYPE } from '../constants.ts';
import type { ComputerScope } from '../types.ts';
import { readControl } from './read-control.ts';

export interface OpenedNote {
  readonly actionID: string;

  // The thread that the action worked for, or null for none.
  readonly threadID: string | null;
  readonly isNewDisk: boolean;
}

// Notes that the action opened the desktop by its own right. Forgetting the action or its thread takes
// the note along, and the right with it.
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
    references: [
      { role: 'copies', target: { type: 'kernel.action', id: note.actionID } },
      ...(note.threadID === null
        ? []
        : [{ role: 'copies', target: { type: THREAD_SUBJECT_TYPE, id: note.threadID } }]),
    ],
    clear: { action: note.actionID, isNewDisk: note.isNewDisk },
  });

  return desktop;
}
