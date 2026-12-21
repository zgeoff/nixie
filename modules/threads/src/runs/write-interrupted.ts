import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import { readOwnThread } from '../thread/read-own-thread.ts';
import type { ThreadsScope } from '../types.ts';

export interface Interrupting {
  readonly feature: string;
  readonly threadID: string;

  // A step of the thread runs in this process now.
  readonly isRunning: boolean;
}

// Keeps the interrupt until a step hears it, so a restart still ends the turn, and returns whether
// it kept one. A thread that neither steps nor waits to look again has no turn to end.
export async function writeInterrupted(
  tx: WriteTx<ThreadsScope>,
  interrupting: Interrupting,
): Promise<boolean> {
  const thread = await readOwnThread(tx, interrupting.feature, interrupting.threadID);

  const hasTurn = interrupting.isRunning || thread.is_stepping === 1 || thread.next_at_ms !== null;

  if (thread.state !== 'open' || !hasTurn) {
    return false;
  }

  await tx.append({
    kind: THREAD_KINDS.interrupted,
    subject: { type: THREAD_SUBJECT_TYPE, id: interrupting.threadID },
  });

  return true;
}
