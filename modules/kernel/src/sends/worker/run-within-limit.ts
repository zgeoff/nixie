import type { AttemptContext } from '../../types.ts';
import { abortGraceMs, defaultTimeLimitMs } from '../constants.ts';
import type { SendsDeps } from '../types.ts';

export interface LimitedAccess extends Pick<AttemptContext, 'read' | 'signal' | 'write'> {
  // Runs another use of the attempt, and refuses it once the attempt has ended.
  readonly refuseLate: <T>(use: () => Promise<T>) => Promise<T>;
}

export interface LimitedWork<T> {
  readonly feature: string;
  readonly limitMs: number | undefined;

  // Aborts when nixie itself cuts its work off.
  readonly signal: AbortSignal;

  // What the work comes to when it runs into its limit.
  readonly late: T;
}

// Runs one attempt or probe within its time limit. At the limit the signal aborts, and every use of
// the tables is refused from then on, a write that is about to commit too. A grace later the work
// counts as late, whether or not it has returned.
export async function runWithinLimit<T>(
  deps: SendsDeps,
  plan: LimitedWork<T>,
  work: (access: LimitedAccess) => Promise<T>,
): Promise<T> {
  const limit = new AbortController();
  const settled = new AbortController();

  // The work can keep what it was given past its end, so the end aborts too.
  const over = AbortSignal.any([plan.signal, limit.signal, settled.signal]);

  const refuseIfOver = (): void => {
    if (over.aborted) {
      throw new Error(`a send attempt of ${plan.feature} used the store after it ended`);
    }
  };

  const refuseLate = async <Result>(use: () => Promise<Result>): Promise<Result> => {
    refuseIfOver();

    const result = await use();

    refuseIfOver();

    return result;
  };

  const waitForLimit = async (): Promise<T> => {
    const cut = AbortSignal.any([settled.signal, plan.signal]);

    await deps.context.clock.sleep(plan.limitMs ?? defaultTimeLimitMs, cut);

    // The work ends on its own, or by nixie's own stop.
    if (cut.aborted) {
      return new Promise<T>(() => {});
    }

    limit.abort(new Error('the attempt took longer than its time limit'));

    await deps.context.clock.sleep(abortGraceMs, plan.signal);

    return plan.late;
  };

  const late = waitForLimit();

  const runWork = async (): Promise<T> => {
    try {
      const result = await work({
        signal: over,
        read: (use) =>
          refuseLate(() =>
            deps.context.read((ktx) =>
              refuseLate(() => use(deps.parts().actions.featureReadTx(ktx, plan.feature))),
            ),
          ),
        write: (use) =>
          refuseLate(() =>
            deps.context.write((ktx) =>
              refuseLate(() => use(deps.parts().actions.featureWriteTx(ktx, plan.feature))),
            ),
          ),
        refuseLate,
      });

      return limit.signal.aborted ? await late : result;
    } catch (error) {
      if (limit.signal.aborted) {
        return late;
      }

      throw error;
    }
  };

  try {
    return await Promise.race([runWork(), late]);
  } finally {
    settled.abort(new Error('the attempt has ended'));
  }
}
