import type { ExecStream, Guest } from '@heynixie/sandbox';

// The guest as the one who opened it may use it: from the abort of their signal on, each call is
// refused and what they run in it is stopped. The sandbox itself can stay awake for others who have
// it open.
export function toEndableGuest(guest: Guest, signal: AbortSignal | undefined): Guest {
  if (signal === undefined) {
    return guest;
  }

  const refuseIfEnded = (): void => {
    if (signal.aborted) {
      throw new Error('the use of this sandbox has ended');
    }
  };

  const whileOpen = async <T>(use: () => Promise<T>): Promise<T> => {
    refuseIfEnded();

    const result = await use();

    refuseIfEnded();

    return result;
  };

  return {
    exec: (command, stop) => {
      const either = stop === undefined ? signal : AbortSignal.any([signal, stop]);

      return whileOpen(() => guest.exec(command, either));
    },
    spawn: async (command) => {
      refuseIfEnded();

      const stream = await guest.spawn(command);

      return stopWithSignal(stream, signal);
    },
    copyIn: (entries) => whileOpen(() => guest.copyIn(entries)),
    copyOut: (paths) => whileOpen(() => guest.copyOut(paths)),
    readFilePaths: (directory, options) => whileOpen(() => guest.readFilePaths(directory, options)),
    readMemoryKills: (stop) =>
      signal.aborted ? Promise.resolve({ kind: 'failed' }) : guest.readMemoryKills(stop),
  };
}

function stopWithSignal(stream: ExecStream, signal: AbortSignal): ExecStream {
  const stop = (): void => {
    void Promise.allSettled([stream.stop()]);
  };

  signal.addEventListener('abort', stop, { once: true });

  void forgetOnExit(stream, () => {
    signal.removeEventListener('abort', stop);
  });

  if (signal.aborted) {
    stop();
  }

  return stream;
}

async function forgetOnExit(stream: ExecStream, forget: () => void): Promise<void> {
  await Promise.allSettled([stream.exit]);

  forget();
}
