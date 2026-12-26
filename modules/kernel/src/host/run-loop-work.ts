import { toErrorFields } from '@heynixie/logger';
import { describeError } from '../act/describe-error.ts';
import type { LoopSignals, LoopWake, RoundReports, WorkerLoop } from './start-worker-loops.ts';

type RoundEnd =
  | { readonly kind: 'ended'; readonly wake: LoopWake }
  | { readonly kind: 'failed'; readonly error: unknown };

// Does one round of the loop's work and reports how it ended. Returns the error of work that threw,
// once the failure is reported. Work that names its failures has ended, and is reported as failed.
export async function runLoopWork(
  loop: Pick<WorkerLoop, 'name' | 'work'>,
  round: RoundReports & LoopSignals,
  atMs: number,
): Promise<RoundEnd> {
  try {
    const ended = await loop.work(atMs, { closing: round.closing, signal: round.signal });

    if (ended?.failures !== undefined && ended.failures.length > 0) {
      await reportFailure(loop.name, round, ended.failures[0]);

      return { kind: 'ended', wake: ended };
    }

    // A round that a hold kept from running, or that left an earlier failure waiting, neither failed nor
    // succeeded.
    if (ended?.isWaiting !== true && ended?.isStillFailing !== true) {
      round.onSuccess(loop.name);
    }

    return { kind: 'ended', wake: ended ?? { nextAtMs: null } };
  } catch (error) {
    await reportFailure(loop.name, round, error);

    return { kind: 'failed', error };
  }
}

async function reportFailure(worker: string, round: RoundReports, error: unknown): Promise<void> {
  await round
    .onFailure({ worker, reason: describeError(error), error: toErrorFields(error) })
    .catch(() => {});
}
