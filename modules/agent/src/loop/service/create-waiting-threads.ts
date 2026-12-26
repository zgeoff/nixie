import type { NextWake, WiredTx, WorkerContext } from '@heynixie/kernel';
import type { LoopScope } from '../types.ts';

type LookAgain = (wired: WiredTx, threadID: string) => Promise<boolean>;

export interface WaitingThreads {
  readonly add: (threadID: string, lookAgain: LookAgain) => void;
  readonly remove: (threadID: string) => void;

  // Steps each of them at once, for a worker that wakes on what a wait may end with.
  readonly lookAgain: (context: WorkerContext<LoopScope>) => Promise<NextWake>;
}

// How soon to ask again for a thread whose step was still running, which may have looked too early.
const BUSY_MS = 250;

// The threads whose turn waits for its model, or may be about to. Memory is enough: after a restart
// each one's next look is a minute away at most.
export function createWaitingThreads(): WaitingThreads {
  const threads = new Map<string, LookAgain>();

  return {
    add: (threadID, lookAgain) => {
      threads.set(threadID, lookAgain);
    },
    remove: (threadID) => {
      threads.delete(threadID);
    },
    lookAgain: async (context) => {
      let isAnyBusy = false;

      for (const [threadID, lookAgain] of threads) {
        const hasLooked = await context.write((tx) => lookAgain(tx.wired, threadID));

        if (hasLooked) {
          threads.delete(threadID);
        } else {
          isAnyBusy = true;
        }
      }

      return { nextAtMs: isAnyBusy ? context.atMs + BUSY_MS : null };
    },
  };
}
