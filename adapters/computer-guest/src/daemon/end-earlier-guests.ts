import type { Clock } from '@zgeoff/std';
import { readProcesses } from '../desktop/read-processes.ts';
import { removeProcesses } from '../desktop/remove-processes.ts';
import { collectEarlierGuests } from './collect-earlier-guests.ts';

// how long an earlier guest gets to close its browser
const END_WAIT_MS = 10_000;
const POLL_MS = 50;

// Asks each earlier guest to end in order, so that its cookies reach the disk, and ends it when it
// doesn't.
export async function endEarlierGuests(clock: Clock): Promise<void> {
  const deadlineMs = clock.now() + END_WAIT_MS;

  const asked = new Set<number>();

  while (clock.now() < deadlineMs) {
    const processes = await readProcesses();

    const earlier = collectEarlierGuests(processes, process.pid);

    if (earlier.length === 0) {
      return;
    }

    for (const pid of earlier) {
      if (!asked.has(pid)) {
        asked.add(pid);

        askToEnd(pid);
      }
    }

    await clock.sleep(POLL_MS);
  }

  await removeProcesses((processes) => collectEarlierGuests(processes, process.pid), clock);
}

function askToEnd(pid: number): void {
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    // it ended by itself after it was listed
  }
}
