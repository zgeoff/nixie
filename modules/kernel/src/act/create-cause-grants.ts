import type { SubjectRef } from '../core-tier/types.ts';
import type { ActionID } from '../types.ts';

// One action's run. Its signal aborts once, so the next action in the same cause runs.
export interface CauseRun {
  readonly signal: AbortSignal;

  // The action's ID once its apply begins, so a forget it runs leaves it to finish.
  actionID: ActionID | null;

  // The action's ID from before its start is recorded, for one whose start commits ahead of its work,
  // so a forget of the action itself cuts it off.
  claimedID: ActionID | null;

  // Each subject a forget erased while the action ran.
  readonly erased: readonly SubjectRef[];
}

export interface CauseGrants {
  readonly add: (cause: readonly SubjectRef[]) => void;
  readonly readCount: (subject: SubjectRef) => number;

  // Aborts once any subject of the cause is stopped.
  readonly signalFor: (cause: readonly SubjectRef[]) => AbortSignal;

  // Tells everything that runs for the subject to end. Call it once the stop has committed.
  readonly abort: (subject: SubjectRef) => void;

  // Begins one action's run in the cause. End it when the action has answered.
  readonly startRun: (cause: readonly SubjectRef[]) => CauseRun;
  readonly endRun: (run: CauseRun) => void;

  // Tells each run but the forgetting action's what a forget erased, and aborts each whose cause
  // holds one of the subjects, or whose action is one. Call it once the forget has committed.
  readonly abortRunning: (subjects: readonly SubjectRef[], except: ActionID | null) => void;
}

interface RunEntry {
  readonly run: CauseRun;
  readonly causeKeys: ReadonlySet<string>;
  readonly forget: AbortController;
  readonly erased: SubjectRef[];
}

// How many capabilities this host granted in each cause, so stopping a cause can say how many it
// revoked, and the signal that reaches the work running for each. It is held in memory: one process
// holds the store, and a restart grants every capability again.
export function createCauseGrants(): CauseGrants {
  const counts = new Map<string, number>();
  const stops = new Map<string, AbortController>();
  const runs = new Map<CauseRun, RunEntry>();

  return {
    add: (cause) => {
      for (const subject of cause) {
        const key = toKey(subject);

        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    },
    readCount: (subject) => counts.get(toKey(subject)) ?? 0,
    signalFor: (cause) =>
      AbortSignal.any(
        cause.map((subject) => {
          const key = toKey(subject);
          const stop = stops.get(key) ?? new AbortController();

          stops.set(key, stop);

          return stop.signal;
        }),
      ),
    abort: (subject) => {
      stops.get(toKey(subject))?.abort();
    },
    startRun: (cause) => {
      const forget = new AbortController();

      const erased: SubjectRef[] = [];
      const run: CauseRun = { signal: forget.signal, actionID: null, claimedID: null, erased };

      runs.set(run, {
        run,
        causeKeys: new Set(cause.map((subject) => toKey(subject))),
        forget,
        erased,
      });

      return run;
    },
    endRun: (run) => {
      runs.delete(run);
    },
    abortRunning: (subjects, except) => {
      // A listener may begin the next run in the cause, which this forget leaves alone.
      const running = [...runs.values()];

      for (const entry of running) {
        if (except !== null && entry.run.actionID === except) {
          continue;
        }

        entry.erased.push(...subjects);

        const claimedID = entry.run.claimedID;

        const isCutOff = subjects.some(
          (subject) =>
            entry.causeKeys.has(toKey(subject)) ||
            (subject.type === 'kernel.action' && subject.id === claimedID),
        );

        if (isCutOff) {
          entry.forget.abort();
        }
      }
    },
  };
}

function toKey(subject: SubjectRef): string {
  return `${subject.type}/${subject.id}`;
}
