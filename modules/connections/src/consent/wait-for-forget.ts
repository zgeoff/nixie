import { subscribeToCommits } from '@heynixie/log/records';
import type { ServiceContext } from '../service-context';
import type { ConnectionRow } from '../types';

export interface ForgetWait {
  readonly context: Pick<ServiceContext, 'log' | 'clock' | 'forgetWaitMs'>;

  // reads the stored row of the connection, null when it is gone
  readonly readRow: () => Promise<ConnectionRow | null>;
}

// Waits until the Forget of a connection has finished, up to the context's limit. Answers whether it
// finished. It reads the connection again after each commit, and gives up when the limit passes on
// the clock. A commit that lands during a read gets one more read before it gives up.
export async function waitForForget(wait: ForgetWait): Promise<boolean> {
  const clock = wait.context.clock;
  const deadlineMs = clock.now() + wait.context.forgetWaitMs;
  const round = { wake: new AbortController(), hasCommit: false };

  const deadline = new AbortController();

  const expire = async (): Promise<'expired'> => {
    await clock.sleep(wait.context.forgetWaitMs, deadline.signal);

    return 'expired';
  };

  const expired = expire();

  const unsubscribe = subscribeToCommits(wait.context.log.writer, () => {
    round.hasCommit = true;

    round.wake.abort();
  });

  try {
    while (true) {
      round.wake = new AbortController();

      round.hasCommit = false;

      const outcome = await Promise.race([wait.readRow(), expired]);

      if (outcome !== 'expired' && isFinished(outcome)) {
        return true;
      }

      if (outcome === 'expired' || clock.now() >= deadlineMs) {
        return await readAfterCommit(wait, round.hasCommit);
      }

      if (!round.hasCommit) {
        await clock.sleep(deadlineMs - clock.now(), round.wake.signal);
      }
    }
  } finally {
    deadline.abort();

    unsubscribe();
  }
}

function isFinished(row: ConnectionRow | null): boolean {
  return row === null || row.binding === 'removed';
}

async function readAfterCommit(wait: ForgetWait, hasCommit: boolean): Promise<boolean> {
  if (!hasCommit) {
    return false;
  }

  const row = await wait.readRow();

  return isFinished(row);
}
