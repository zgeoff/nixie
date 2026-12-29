import type { WiredTx, WriteTx } from '@heynixie/kernel';
import { THREAD_KINDS, THREAD_SUBJECT_TYPE } from '../constants.ts';
import type { ThreadRow } from '../state/read-thread-row.ts';
import type { ThreadsScope } from '../types.ts';

export interface InterruptOptions {
  readonly rejectHeldApprovals?: string;
  readonly writeInterrupt?: (wired: WiredTx) => Promise<boolean>;
  readonly stopsCause?: true;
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

  if (interrupting.options?.stopsCause === true) {
    await tx.stopCause(subject);
  }

  if (interrupting.options?.rejectHeldApprovals !== undefined) {
    await tx.rejectHeldApprovals(subject, interrupting.options.rejectHeldApprovals);
  }

  const hasTurn =
    interrupting.isRunning ||
    thread.is_stepping === 1 ||
    thread.is_turn_open === 1 ||
    thread.next_at_ms !== null;

  if (thread.state !== 'open' || !hasTurn) {
    return false;
  }

  const allowed = await interrupting.options?.writeInterrupt?.(tx.wired);

  if (allowed === false) {
    return false;
  }

  await tx.append({
    kind: THREAD_KINDS.interrupted,
    subject,
  });

  return true;
}
