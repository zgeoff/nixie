import type { SubjectRef } from '../core-tier/types.ts';
import type { ActionID } from '../types.ts';

export interface CauseRun {
  readonly signal: AbortSignal;
  readonly claim: (id: ActionID) => void;
  readonly end: () => void;
}

export interface CauseGrants {
  // Aborts once any subject of the cause is stopped.
  readonly signalFor: (cause: readonly SubjectRef[]) => AbortSignal;

  // Tells everything that runs for the subject to end. Call it once the stop has committed.
  readonly abort: (subject: SubjectRef) => void;

  readonly startRun: (id?: ActionID) => CauseRun;
  readonly abortAction: (id: ActionID) => void;
}

// The signal that reaches the work running for each cause. It is held in memory: one process holds
// the store, and a restart grants every capability again.
export function createCauseGrants(): CauseGrants {
  const stops = new Map<string, AbortController>();
  const runs = new Map<ActionID, Set<AbortController>>();

  return {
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
    startRun: (id) => {
      const controller = new AbortController();

      let claimed: ActionID | undefined;

      const claim = (actionID: ActionID) => {
        claimed = actionID;

        const active = runs.get(actionID) ?? new Set<AbortController>();

        active.add(controller);
        runs.set(actionID, active);
      };

      if (id !== undefined) {
        claim(id);
      }

      return {
        signal: controller.signal,
        claim,
        end: () => {
          if (claimed === undefined) {
            return;
          }

          const active = runs.get(claimed);

          active?.delete(controller);

          if (active?.size === 0) {
            runs.delete(claimed);
          }
        },
      };
    },
    abortAction: (id) => {
      for (const controller of runs.get(id) ?? []) {
        controller.abort();
      }
    },
  };
}

function toKey(subject: SubjectRef): string {
  return `${subject.type}/${subject.id}`;
}
