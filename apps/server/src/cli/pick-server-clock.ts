import invariant from 'tiny-invariant';
import type { CLIClock, ServerClock } from '../types';

// The clock a command runs on: the crash harness's when a test passes one, and main's otherwise.
export function pickServerClock(io: CLIClock, command: string): ServerClock {
  if (io.harness !== undefined) {
    return { harness: io.harness };
  }

  invariant(io.clock !== undefined, `the ${command} command runs with the clock that main passes`);

  return { clock: io.clock };
}
