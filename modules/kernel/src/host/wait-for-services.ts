import type { Clock } from '../types.ts';
import type { NamedService } from './create-host.ts';
import type { WorkerFailure } from './start-worker-loops.ts';

// How long a service may take to get ready before the host names it.
const READY_WARNING_MS = 10_000;

// Waits until every service is ready, with no limit. A service still not ready after 10 s on the
// clock is named once, as a worker failure, so a start that hangs says which service holds it.
export async function waitForServices(
  services: readonly NamedService[],
  clock: Clock,
  onWorkerFailure: (failure: WorkerFailure) => void,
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
          onWorkerFailure({
            worker: service.name,
            reason: `the ${service.name} service is not ready after 10 s`,
          });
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
