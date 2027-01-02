import type { WriteTx } from '@heynixie/kernel';
import type { ReadActionThread } from '@heynixie/threads';
import { readUseThread } from '../state/read-use-thread.ts';
import type { ComputerScope, ControlRow } from '../types.ts';

// The thread that hears of the desktop now, or null for nobody: the one that heard of the take-over
// that goes on, else the one whose ask stands, else the one that used the desktop last. An ask from
// no thread stands all the same, and nobody hears.
export function readTakenThread(
  tx: WriteTx<ComputerScope>,
  readActionThread: ReadActionThread,
  control: ControlRow | null,
): Promise<string | null> {
  if (control !== null && control.held_by !== null) {
    return Promise.resolve(control.held_thread);
  }

  return control !== null && control.ask_event_id !== null
    ? Promise.resolve(control.ask_thread)
    : readUseThread(tx, readActionThread);
}
