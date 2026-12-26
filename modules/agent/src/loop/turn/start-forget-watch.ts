import { toSettledResult } from '@zgeoff/std';
import { probeRequestLost } from './probe-request-lost.ts';
import type { SentIDs, StepRun } from './types.ts';
import { waitForAbort } from './wait-for-abort.ts';

export interface ForgetWatch {
  // Aborts once a forget took something that the request holds.
  readonly lost: AbortSignal;
  readonly stop: () => void;
}

// Looks at the step's records and the request's files, by ID, after each forget of anything. Whoever keeps what the request gave
// looks once more in that commit, so a look that fails here only costs the rest of the request.
export function startForgetWatch(run: StepRun, sentIDs: SentIDs): ForgetWatch {
  const lost = new AbortController();
  const stopped = new AbortController();

  const watch = async (): Promise<void> => {
    let sinceSeq = run.forgetSeq;

    while (!stopped.signal.aborted) {
      await waitForAbort(AbortSignal.any([run.thread.step.forgotten(sinceSeq), stopped.signal]));

      if (stopped.signal.aborted) {
        return;
      }

      const read = await run.ctx.read(async (tx) => ({
        isLost: await probeRequestLost(tx, run, sentIDs),
        lastForgetSeq: await tx.readLastForgetSeq(),
      }));

      if (read.isLost) {
        lost.abort();

        return;
      }

      sinceSeq = read.lastForgetSeq;
    }
  };

  // A look that fails settles here, so it never rejects with nobody listening.
  void toSettledResult(watch());

  return {
    lost: lost.signal,
    stop: () => {
      stopped.abort();
    },
  };
}
