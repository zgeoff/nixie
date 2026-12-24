import { SendRefusedError } from '@heynixie/kernel';
import type { Clock } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import { ServerFaultError } from '../server-fault-error.ts';

export interface WorkLimit {
  readonly clock: Clock;
  readonly limitMs: number;

  // Aborts when the work that asks has ended.
  readonly signal: AbortSignal;

  // Why the work was given up, in words for the user.
  readonly reason: string;
}

// Aborts the work once its time is over, however the server spreads its bytes, and stops the wait when
// the work ends first.
export async function withLimit<T>(
  limit: WorkLimit,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const done = new AbortController();
  const late = new AbortController();

  const abortLate = async () => {
    await limit.clock.sleep(limit.limitMs, AbortSignal.any([limit.signal, done.signal]));

    late.abort(new ServerFaultError(limit.reason));
  };

  const waiting = toSettledResult(abortLate());

  try {
    return await work(AbortSignal.any([limit.signal, late.signal]));
  } catch (error) {
    // A request says only that it was cut off, and a refusal says that nothing changed.
    if (
      late.signal.aborted &&
      !limit.signal.aborted &&
      !done.signal.aborted &&
      !(error instanceof SendRefusedError)
    ) {
      throw late.signal.reason;
    }

    throw error;
  } finally {
    done.abort();

    await waiting;
  }
}
