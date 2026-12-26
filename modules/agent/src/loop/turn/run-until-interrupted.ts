import { readIsInterrupted } from '../state/read-is-interrupted.ts';
import type { StepRun } from './types.ts';

// Runs outside work of a turn with a signal that aborts once the user's interrupt of the turn is
// recorded, or returns null and runs nothing when it already is. The signal is held before the look,
// so an interrupt that commits between the two is never missed.
export async function runUntilInterrupted<T>(
  run: StepRun,
  turnID: string,
  work: (interrupted: AbortSignal) => Promise<T>,
): Promise<T | null> {
  const active = run.runtime.active;
  const threadID = run.thread.threadID;

  const interrupt = new AbortController();

  active.set(threadID, interrupt);

  try {
    const isInterrupted = await run.ctx.read((tx) => readIsInterrupted(tx, threadID, turnID));

    return isInterrupted ? null : await work(interrupt.signal);
  } finally {
    active.delete(threadID);
  }
}
