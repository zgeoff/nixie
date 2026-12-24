import type { Clock } from '@zgeoff/std';
import { readProcesses } from './read-processes';
import type { RunningProcess } from './types';

const removeWaitMs = 5000;

// Ends the processes that the function collects, and waits until it collects none. Each round lists
// the processes again, because a guest that still runs starts its desktop's processes again.
export async function removeProcesses(
  collectPIDs: (processes: readonly RunningProcess[]) => readonly number[],
  clock: Clock,
): Promise<void> {
  const deadlineMs = clock.now() + removeWaitMs;

  for (;;) {
    const processes = await readProcesses();

    const pids = collectPIDs(processes);

    if (pids.length === 0) {
      return;
    }

    if (clock.now() >= deadlineMs) {
      throw new Error(`these processes did not end: ${pids.join(', ')}`);
    }

    for (const pid of pids) {
      killProcess(pid);
    }

    await clock.sleep(50);
  }
}

function killProcess(pid: number): void {
  try {
    process.kill(pid, 'SIGKILL');
  } catch (error) {
    // the process ended by itself after it was listed
    if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) {
      throw error;
    }
  }
}
