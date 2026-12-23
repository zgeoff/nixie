import type { Clock, Log } from '../types.ts';
import type { NamedService } from './create-host.ts';

// How long a service may take to get ready before the host names it.
const READY_WARNING_MS = 10_000;

// Waits until every service is ready, with no limit. A service still not ready after 10 s on the
// clock is named once in the log, so a start that hangs says which service holds it.
export async function waitForServices(
  services: readonly NamedService[],
  clock: Clock,
  log: Log,
): Promise<void> {
  await Promise.all(
    services.map(async (service) => {
      const ready = service.running.ready;

      if (ready === undefined) {
        return;
      }

      const timer = new AbortController();

      const state = { isSettled: false };

      const warning = (async () => {
        await clock.sleep(READY_WARNING_MS, timer.signal);

        if (!state.isSettled) {
          log(
            'kernel.service_not_ready',
            { service: service.name, waitedMs: READY_WARNING_MS },
            'warn',
          );
        }
      })();

      try {
        await ready;
      } finally {
        state.isSettled = true;

        timer.abort();
      }

      await warning;
    }),
  );
}
