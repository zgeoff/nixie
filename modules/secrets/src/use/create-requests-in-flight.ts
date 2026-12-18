import { SecretRefusedError } from '../secret-refused-error.ts';

export interface RequestInFlight {
  readonly signal: AbortSignal;
  readonly end: () => void;
}

export interface RequestsInFlight {
  readonly start: (key: string, signal?: AbortSignal | null) => RequestInFlight;
  readonly cut: (key: string) => void;
}

const WITHDRAWN = 'nixie may no longer use this secret, so it sent nothing';

// Every use of a secret by its whole key, which names the feature that owns it, from before the value is read until its answer is in. A withdrawal cuts
// them all and refuses each later one, so nothing leaves between a check and a send.
export function createRequestsInFlight(): RequestsInFlight {
  const running = new Map<string, Set<AbortController>>();
  const withdrawn = new Set<string>();

  return {
    start: (key, signal) => {
      if (withdrawn.has(key)) {
        throw new SecretRefusedError(WITHDRAWN);
      }

      const controller = new AbortController();

      const started = running.get(key) ?? new Set();

      started.add(controller);
      running.set(key, started);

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
    cut: (key) => {
      withdrawn.add(key);

      for (const controller of running.get(key) ?? []) {
        controller.abort(new SecretRefusedError(WITHDRAWN));
      }

      running.delete(key);
    },
  };
}
