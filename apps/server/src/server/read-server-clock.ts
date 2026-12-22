import type { Clock } from '@heynixie/clock';

// what a crash harness brings: the clock it advances
interface HarnessClock {
  readonly link: { readonly clock: Clock };
}

type ClockSource =
  | { readonly harness: HarnessClock; readonly clock?: never }
  | { readonly harness?: never; readonly clock: Clock };

// The clock the server runs on: the crash harness's when a test passes one, and main's otherwise.
export function readServerClock(options: ClockSource): Clock {
  return options.harness === undefined ? options.clock : options.harness.link.clock;
}
