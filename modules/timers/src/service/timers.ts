import type { InstalledUse, Service } from '@heynixie/kernel';
import { createTimerParts } from '../create-timer-parts.ts';
import type { ReadZone } from '../repeats/write-repeat-armed.ts';
import type { DueHandler } from '../types.ts';
import { TIMERS_SERVICE, attachKey, readAttachable } from './attach-key.ts';

export interface TimersOptions {
  // The user's zone now, such as where their newest message came from. A repeat in the user's zone
  // moves with it.
  readonly readZone?: ReadZone;
}

// The timers service: it keeps every feature's times, and calls the feature back when one comes.
export function timers(options: TimersOptions = {}): Service<typeof TIMERS_SERVICE> {
  const handlers: Record<string, DueHandler> = {};
  const parts = createTimerParts({ ...options, handlers });

  return {
    key: TIMERS_SERVICE,
    owner: parts.feature,
    access: 'handlers',
    check: findRepeatedUse,
    start: (uses) => {
      const releases = uses.map((installed) => {
        const use = readAttachable(installed)[attachKey];

        handlers[installed.feature] = use.handler;

        return use.attach(parts.timers);
      });

      return {
        stop: () => {
          for (const release of releases) {
            release();
          }

          return Promise.resolve([]);
        },
      };
    },
  };
}

function findRepeatedUse(uses: readonly InstalledUse[]): string | null {
  const names = uses.map((installed) => installed.feature);
  const repeated = names.find((name, index) => names.indexOf(name) !== index);

  return repeated === undefined
    ? null
    : `${repeated} names two timers; name one, and tell its times apart by their keys`;
}
