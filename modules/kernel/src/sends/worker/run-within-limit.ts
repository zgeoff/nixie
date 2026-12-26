import type { AttemptContext } from '../../types.ts';
import { abortGraceMs, defaultTimeLimitMs } from '../constants.ts';
import type { SendsDeps } from '../types.ts';

export interface LimitedAccess extends Pick<AttemptContext, 'read' | 'signal' | 'write'> {
  // Runs another use of the attempt, and refuses it once the attempt has ended.
  readonly refuseLate: <T>(use: () => Promise<T>) => Promise<T>;

  // Starts the time limit again, as when a service sends a byte.
  readonly noteHeard: () => void;
}

export interface LimitedWork<T> {
  readonly feature: string;
  readonly limitMs: number | undefined;

  // Aborts when nixie itself cuts its work off.
  readonly signal: AbortSignal;

  // Ends the work early, as its limit does. Left out, only the limit does.
  readonly cut?: AbortSignal;

  // What the work comes to when it runs into its limit, or is cut.
  readonly late: T;
}

// Runs one attempt or probe within its time limit, counted from what it last heard. At the limit, or
// once it is cut, its signal aborts and every use of the tables is refused, a write about to commit
// too. A grace later it counts as late, returned or not. Work cut before it starts never runs.
export async function runWithinLimit<T>(
  deps: SendsDeps,
  plan: LimitedWork<T>,
  work: (access: LimitedAccess) => Promise<T>,
): Promise<T> {
  const cuts = plan.cut === undefined ? [] : [plan.cut];

  if (cuts.some((cut) => cut.aborted)) {
    return plan.late;
  }

  const limit = new AbortController();
  const settled = new AbortController();

  const late = AbortSignal.any([limit.signal, ...cuts]);

  // The work can keep what it was given past its end, so the end aborts too.
  const over = AbortSignal.any([plan.signal, late, settled.signal]);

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

  // Aborts when something is heard, and a new one takes its place.
  const quiet = { until: new AbortController() };

  const noteHeard = (): void => {
    quiet.until.abort();
  };

  const waitForLimit = async (): Promise<T> => {
    const ended = AbortSignal.any([settled.signal, plan.signal]);
    const waited = AbortSignal.any([ended, ...cuts]);

    // It waits the whole limit again each time, because the clock on the wall can be set back.
    for (;;) {
      const heard = quiet.until.signal;

      await deps.context.clock.sleep(
        plan.limitMs ?? defaultTimeLimitMs,
        AbortSignal.any([waited, heard]),
      );

      if (waited.aborted || !heard.aborted) {
        break;
      }

      quiet.until = new AbortController();
    }

    // The work ends on its own, or by nixie's own stop.
    if (ended.aborted) {
      return new Promise<T>(() => {});
    }

    limit.abort(new Error('it took longer than its time limit'));

    await deps.context.clock.sleep(abortGraceMs, plan.signal);

    return plan.late;
  };

  const lateResult = waitForLimit();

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
        noteHeard,
      });

      return late.aborted ? await lateResult : result;
    } catch (error) {
      if (late.aborted) {
        return lateResult;
      }

      throw error;
    }
  };

  try {
    return await Promise.race([runWork(), lateResult]);
  } finally {
    settled.abort(new Error('the attempt has ended'));
  }
}
