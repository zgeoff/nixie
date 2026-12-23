import type { Clock } from '@heynixie/kernel';
import { HostSilentError } from '@heynixie/sandbox';
import type { Guest, SandboxRuntime } from '@heynixie/sandbox';
import { RUNTIME_WAIT_MS } from '../constants.ts';
import type { HostState } from './create-host-state.ts';
import { pingHost } from './ping-host.ts';
import { waitWithin } from './wait-within.ts';

// The runtime was not asked, so nothing was made or changed.
export class RuntimeClosedError extends Error {
  override readonly name = 'RuntimeClosedError';

  constructor(reason: string) {
    super(`the sandbox host can't be used yet: ${reason}`);
  }
}

// The runtime as the service calls it. Each call tells the host's state what came of it, and before
// the host has ever answered, each fails at once with the reason.
export function makeWatchedRuntime(
  state: HostState,
  clock: Clock,
): Omit<SandboxRuntime, 'networks'> {
  // The creates refused before the host ever answered. It never made these, so their destroy is done.
  const refusedIDs = new Set<string>();

  const requireRuntime = (): SandboxRuntime => {
    const runtime = state.getRuntime();

    if (runtime === null) {
      throw new RuntimeClosedError(state.readHost().reason ?? 'it has not answered');
    }

    return runtime;
  };

  // A call that hangs says nothing of its host, so a ping settles it.
  const checkSlowCall = async (work: Promise<unknown>): Promise<void> => {
    const limit = { isOver: false };
    const settled = Promise.allSettled([work]);

    try {
      await waitWithin(settled, { clock, limitMs: RUNTIME_WAIT_MS });
    } catch {
      limit.isOver = true;
    }

    if (limit.isOver) {
      await Promise.allSettled([pingHost(state, requireRuntime(), clock)]);
    }
  };

  const watch = async <T>(work: Promise<T>): Promise<T> => {
    try {
      const result = await work;

      state.recordAnswer(clock.now());

      return result;
    } catch (error) {
      if (error instanceof HostSilentError) {
        state.recordSilence(error.message);
      } else if (!state.readHost().isReady && state.getRuntime() !== null) {
        // The host may have refused, which shows it is back, or the call never reached it.
        void Promise.allSettled([pingHost(state, requireRuntime(), clock)]);
      }

      throw error;
    }
  };

  const call = <T>(run: (runtime: SandboxRuntime) => Promise<T>): Promise<T> => {
    const work = Promise.try(() => run(requireRuntime()));

    void checkSlowCall(work);

    return watch(work);
  };

  return {
    create: async (id, spec, answer, forwards) => {
      if (state.getRuntime() === null) {
        refusedIDs.add(id);
      }

      const guest = await call((runtime) => runtime.create(id, spec, answer, forwards));

      return toWatchedGuest(guest, state);
    },
    open: async (id, spec, answer, forwards) => {
      const guest = await call((runtime) => runtime.open(id, spec, answer, forwards));

      return guest === null ? null : toWatchedGuest(guest, state);
    },
    sleep: (id) => call((runtime) => runtime.sleep(id)),
    destroy: async (id) => {
      if (!refusedIDs.delete(id)) {
        await call((runtime) => runtime.destroy(id));
      }
    },
    ping: (signal) => watch(Promise.try(() => requireRuntime().ping(signal))),
    takeImage: (image, signal) =>
      watch(Promise.try(() => requireRuntime().takeImage(image, signal))),
  };
}

// A command that runs for hours is no slow host, so a guest's calls have no limit here. One that
// ends says nothing of the host either, because a runtime's own client can end it.
function toWatchedGuest(guest: Guest, state: HostState): Guest {
  const watch = async <T>(work: Promise<T>): Promise<T> => {
    try {
      return await work;
    } catch (error) {
      if (error instanceof HostSilentError) {
        state.recordSilence(error.message);
      }

      throw error;
    }
  };

  return {
    exec: (command, signal) => watch(guest.exec(command, signal)),
    spawn: (command) => watch(guest.spawn(command)),
    copyIn: (entries, signal) => watch(guest.copyIn(entries, signal)),
    copyOut: (paths, signal) => watch(guest.copyOut(paths, signal)),
    readFilePaths: (directory, options) => watch(guest.readFilePaths(directory, options)),
    readMemoryKills: guest.readMemoryKills,
  };
}
