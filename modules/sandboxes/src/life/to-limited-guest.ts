import type { Clock } from '@heynixie/kernel';
import type { ExecStream, Guest } from '@heynixie/sandbox';
import { RUNTIME_WAIT_MS } from '../constants.ts';
import { waitWithin } from './wait-within.ts';

export interface GuestLimits {
  readonly clock: Clock;

  // Ends the running command, and refuses the next.
  readonly signal: AbortSignal;
}

// The guest as a carry-over may use it: each command ends within 120 seconds, however many it runs.
export function toLimitedGuest(guest: Guest, limits: GuestLimits): Guest {
  const run = async <T>(start: (stop: AbortSignal) => Promise<T>): Promise<T> => {
    limits.signal.throwIfAborted();

    const ended = new AbortController();

    try {
      return await waitWithin(start(ended.signal), {
        clock: limits.clock,
        limitMs: RUNTIME_WAIT_MS,
        signal: limits.signal,
      });
    } finally {
      ended.abort();
    }
  };

  return {
    exec: (command, signal) =>
      run((stop) => {
        const either = signal === undefined ? stop : AbortSignal.any([signal, stop]);

        return guest.exec(command, either);
      }),
    spawn: async (command) => {
      const starting: { spawned: Promise<ExecStream> | null } = { spawned: null };

      try {
        const stream = await run(() => {
          starting.spawned = guest.spawn(command);

          return starting.spawned;
        });

        void stopWhenLate(stream, limits);

        return stream;
      } catch (error) {
        // Its caller stopped waiting, so nobody else would stop it.
        void stopOnceStarted(starting.spawned);
        throw error;
      }
    },
    copyIn: (entries) => run(() => guest.copyIn(entries)),
    copyOut: (paths) => run(() => guest.copyOut(paths)),
    readFilePaths: (directory, options) => run(() => guest.readFilePaths(directory, options)),
    readMemoryKills: (signal) => {
      const signals = signal === undefined ? [limits.signal] : [signal, limits.signal];

      return guest.readMemoryKills(AbortSignal.any(signals));
    },
  };
}

async function stopWhenLate(stream: ExecStream, limits: GuestLimits): Promise<void> {
  const exited = Promise.allSettled([stream.exit]);

  try {
    await waitWithin(exited, {
      clock: limits.clock,
      limitMs: RUNTIME_WAIT_MS,
      signal: limits.signal,
    });
  } catch {
    await Promise.allSettled([stream.stop()]);
  }
}

async function stopOnceStarted(spawned: Promise<ExecStream> | null): Promise<void> {
  try {
    const stream = await spawned;

    await stream?.stop();
  } catch {
    // It never started.
  }
}
