import { subscribeToCommits } from '@heynixie/log/records';
import { readConnectionRowByID } from '../connection/read-connection-rows';
import type { ServiceContext } from '../service-context';

// Waits until the Forget of a connection has finished, up to the context's limit. Answers whether it
// finished. It reads the connection again after each commit, and gives up when the limit passes on
// the clock.
export async function waitForForget(
  context: Pick<ServiceContext, 'log' | 'clock' | 'forgetWaitMs'>,
  connectionID: string,
): Promise<boolean> {
  const clock = context.clock;
  const deadlineMs = clock.now() + context.forgetWaitMs;
  const round = { wake: new AbortController(), hasCommit: false };

  const unsubscribe = subscribeToCommits(context.log.writer, () => {
    round.hasCommit = true;

    round.wake.abort();
  });

  try {
    while (true) {
      round.wake = new AbortController();

      round.hasCommit = false;

      const row = await readConnectionRowByID(context.log, connectionID);

      if (row === null || row.binding === 'removed') {
        return true;
      }

      const remainingMs = deadlineMs - clock.now();

      if (remainingMs <= 0) {
        return false;
      }

      if (!round.hasCommit) {
        await clock.sleep(remainingMs, round.wake.signal);
      }
    }
  } finally {
    unsubscribe();
  }
}
