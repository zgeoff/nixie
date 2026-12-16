import type { LinkFetch } from '@heynixie/contract';
import type { Clock } from '@zgeoff/std';
import { systemClock } from '@zgeoff/std';

export interface WebPowers {
  readonly clock: Clock;
  readonly fetch: LinkFetch;

  // the environment of the server process; the browser never calls it
  readonly readEnv: (name: string) => string | undefined;
}

// The one place the web client reads the system clock, the global `fetch` and the process
// environment, so each module below takes them from its caller.
export function startWeb(): WebPowers {
  return {
    clock: systemClock,
    fetch: (url, init) => fetch(url, init),
    readEnv: (name) => process.env[name],
  };
}
