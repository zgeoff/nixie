import type { WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';

export interface InterruptOptions {
  readonly rejectHeldApprovals: string;
}

export interface Interrupting {
  readonly options?: InterruptOptions | undefined;
  readonly thread: ThreadRow;

  // A step of the thread runs in this process now.
  readonly isRunning: boolean;
}

// Keeps the interrupt until a step hears it, so a restart still ends the turn, and returns whether
// it kept one. A thread that neither steps nor waits to look again has no turn to end.
export async function writeInterrupted(
  tx: WriteTx<ThreadsScope>,
  interrupting: Interrupting,
): Promise<boolean> {
  const thread = interrupting.thread;
  const subject = { type: THREAD_SUBJECT_TYPE, id: thread.thread_id } as const;

  if (interrupting.options !== undefined) {
    await tx.rejectHeldApprovals(subject, interrupting.options.rejectHeldApprovals);
  }

  const hasTurn = interrupting.isRunning || thread.is_stepping === 1 || thread.next_at_ms !== null;

  if (thread.state !== 'open' || !hasTurn) {
    return false;
  }

  await tx.append({
    kind: THREAD_KINDS.interrupted,
    subject,
  });

  return true;
}
