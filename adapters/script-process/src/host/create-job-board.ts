import type { Next } from '@heynixie/script-replay';
import type { Clock } from '@zgeoff/std';
import { ANSWER_LIMIT_MS } from '../constants.ts';
import type { DoneJob, ReplayJob, ReplayWork } from '../protocol/types.ts';

export interface JobBoard {
  // Settles once the program gives the replay's answer back, or as broke when none came in time.
  readonly run: (work: ReplayWork, signal: AbortSignal) => Promise<Next>;

  // The program started again under this name, so what an earlier start had goes to this one.
  readonly open: (opening: string) => void;
  readonly isOpen: (opening: string) => boolean;

  // The next job for the opening, or null once the signal aborts or another opening took its place.
  readonly take: (opening: string, signal: AbortSignal) => Promise<ReplayJob | null>;

  // Takes one answer for each job, and only from the opening that has it.
  readonly end: (opening: string, done: DoneJob) => void;
}

interface Entry {
  readonly job: ReplayJob;
  readonly settle: (next: Next) => void;

  // The opening that has it, or null while it waits for one.
  givenTo: string | null;
  timer: AbortController;
}

// The replays that wait for the program in the sandbox, and those it has.
export function createJobBoard(clock: Clock): JobBoard {
  const entries = new Map<string, Entry>();

  const held: { opening: string | null; changed: PromiseWithResolvers<void> } = {
    opening: null,
    changed: Promise.withResolvers<void>(),
  };

  // Lets each waiting request for work look again.
  const wake = (): void => {
    const changed = held.changed;

    held.changed = Promise.withResolvers<void>();

    changed.resolve();
  };

  const startTimer = async (entry: Entry): Promise<void> => {
    const timer = new AbortController();

    entry.timer.abort();

    entry.timer = timer;

    await clock.sleep(ANSWER_LIMIT_MS, timer.signal);

    if (!timer.signal.aborted) {
      entry.settle({ kind: 'broke', isSilent: true });
    }
  };

  return {
    run: async (work, signal) => {
      signal.throwIfAborted();

      const jobID = crypto.randomUUID();
      const settled = Promise.withResolvers<Next>();

      const entry: Entry = {
        job: { ...work, jobID },
        settle: settled.resolve,
        givenTo: null,
        timer: new AbortController(),
      };

      const stop = (): void => {
        settled.reject(signal.reason);
      };

      signal.addEventListener('abort', stop, { once: true });
      entries.set(jobID, entry);
      void startTimer(entry);
      wake();

      try {
        return await settled.promise;
      } finally {
        signal.removeEventListener('abort', stop);
        entries.delete(jobID);
        entry.timer.abort();
      }
    },
    open: (opening) => {
      held.opening = opening;

      for (const entry of entries.values()) {
        entry.givenTo = null;
        void startTimer(entry);
      }

      wake();
    },
    isOpen: (opening) => held.opening === opening,
    take: async (opening, signal) => {
      while (held.opening === opening && !signal.aborted) {
        const free = [...entries.values()].find((entry) => entry.givenTo === null);

        if (free !== undefined) {
          free.givenTo = opening;

          return free.job;
        }

        await waitForEither(held.changed.promise, signal);
      }

      return null;
    },
    end: (opening, done) => {
      const entry = entries.get(done.jobID);

      if (entry?.givenTo === opening) {
        entry.settle(done.next);
      }
    },
  };
}

async function waitForEither(changed: Promise<void>, signal: AbortSignal): Promise<void> {
  const aborted = Promise.withResolvers<void>();

  signal.addEventListener(
    'abort',
    () => {
      aborted.resolve();
    },
    { once: true },
  );

  await Promise.race([changed, aborted.promise]);
}
