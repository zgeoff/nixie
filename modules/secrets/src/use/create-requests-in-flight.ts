import { SecretRefusedError } from '../secret-refused-error.ts';

export interface RequestInFlight {
  readonly signal: AbortSignal;
  readonly end: () => void;
}

export interface RequestsInFlight {
  readonly start: (ref: string, signal?: AbortSignal | null) => RequestInFlight;
  readonly cut: (ref: string) => void;
}

// Every use of a secret, from before its value is read until its answer is in. Removing the secret
// cuts them all. A later use finds no value to read, so nothing has to remember the cut.
export function createRequestsInFlight(): RequestsInFlight {
  const running = new Map<string, Set<AbortController>>();

  return {
    start: (ref, signal) => {
      const controller = new AbortController();

      const started = running.get(ref) ?? new Set();

      started.add(controller);
      running.set(ref, started);

      return {
        signal:
          signal === undefined || signal === null
            ? controller.signal
            : AbortSignal.any([controller.signal, signal]),
        end: () => {
          started.delete(controller);
        },
      };
    },
    cut: (ref) => {
      for (const controller of running.get(ref) ?? []) {
        controller.abort(new SecretRefusedError('nixie may no longer use this secret'));
      }

      running.delete(ref);
    },
  };
}
