import { toErrorFields } from '@heynixie/logger';
import { describeError } from '../act/describe-error.ts';
import type { LoopSignals, LoopWake, RoundReports, WorkerLoop } from './start-worker-loops.ts';

type RoundEnd =
  | { readonly kind: 'ended'; readonly wake: LoopWake }
  | { readonly kind: 'failed'; readonly error: unknown };

// Does one round of the loop's work and reports how it ended. Returns the error of work that failed,
// once the failure is reported.
export async function runLoopWork(
  loop: Pick<WorkerLoop, 'name' | 'work'>,
  round: RoundReports & LoopSignals,
  atMs: number,
): Promise<RoundEnd> {
  try {
    const ended = await loop.work(atMs, { closing: round.closing, signal: round.signal });

    // A round a hold kept from running neither failed nor succeeded.
    if (ended?.isWaiting !== true) {
      round.onSuccess(loop.name);
    }

    return { kind: 'ended', wake: ended ?? { nextAtMs: null } };
  } catch (error) {
    await round
      .onFailure({
        worker: loop.name,
        reason: describeError(error),
        error: toErrorFields(error),
      })
      .catch(() => {});

    return { kind: 'failed', error };
  }
}
