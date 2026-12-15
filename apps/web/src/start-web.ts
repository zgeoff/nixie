import type { LinkFetch } from '@heynixie/contract';
import type { Clock } from '@zgeoff/std';
import { systemClock } from '@zgeoff/std';

export interface WebPowers {
  readonly clock: Clock;
  readonly fetch: LinkFetch;
}

// The one place the web client reads the system clock and the global `fetch`, so each module below
// takes them from its caller.
export function startWeb(): WebPowers {
  return { clock: systemClock, fetch: (url, init) => fetch(url, init) };
}
