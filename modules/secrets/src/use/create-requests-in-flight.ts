import { SendRefusedError } from '@heynixie/kernel';
import type { Sites } from '../types.ts';

export interface RequestInFlight {
  readonly signal: AbortSignal;
  readonly end: () => void;
}

// Whether the request may go on once the secret's sites are these.
type MayGoOn = (sites: Sites) => boolean;

export interface RequestsInFlight {
  readonly start: (
    ref: string,
    signal?: AbortSignal | null,
    mayGoOn?: MayGoOn,
    grantID?: string,
  ) => RequestInFlight;

  // Ends every use of the secret, or with its new sites, each use that those leave out.
  readonly cut: (ref: string, sites?: Sites | null, grantID?: string) => void;
}

// Every use of a secret, from before its value is read until its answer is in. Removing the secret
// cuts them all. A later use finds no value to read, so nothing has to remember the cut.
export function createRequestsInFlight(): RequestsInFlight {
  const grants = new WeakMap<AbortController, string>();
  const running = new Map<string, Map<AbortController, MayGoOn>>();

  return {
    start: (ref, signal, mayGoOn, grantID) => {
      const controller = new AbortController();

      const started = running.get(ref) ?? new Map<AbortController, MayGoOn>();

      if (grantID !== undefined) {
        grants.set(controller, grantID);
      }

      started.set(controller, mayGoOn ?? (() => false));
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
    cut: (ref, sites, grantID) => {
      const started = running.get(ref) ?? new Map<AbortController, MayGoOn>();

      for (const [controller, mayGoOn] of started) {
        if (grantID !== undefined && grants.get(controller) !== grantID) {
          continue;
        }

        if (sites === undefined || sites === null || !mayGoOn(sites)) {
          started.delete(controller);

          // The request may have left already, which only the code that sends it can tell.
          controller.abort(
            new SendRefusedError('nixie may no longer use this secret', { changed: 'unknown' }),
          );
        }
      }
    },
  };
}
