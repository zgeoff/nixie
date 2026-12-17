import type { Clock } from './types.ts';

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: async (durationMs, signal) => {
    if (signal.aborted) {
      return;
    }

    const woken = Promise.withResolvers<undefined>();

    const wake = () => {
      woken.resolve(undefined);
    };

    const timer = setTimeout(wake, durationMs);

    signal.addEventListener('abort', wake, { once: true });

    await woken.promise;

    clearTimeout(timer);

    signal.removeEventListener('abort', wake);
  },
};
