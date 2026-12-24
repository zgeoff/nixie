import { readFile, readdir } from 'node:fs/promises';
import { toSettledResult } from '@zgeoff/std';

// A native thread takes the name of the thread that starts it, and Bun gives each worker and helper
// thread a name of its own.
export async function readMainNamedThreads(): Promise<ReadonlySet<string>> {
  const mainThreadName = await readThreadName(String(process.pid));
  const threadIDs = await readdir('/proc/self/task');

  // a thread that ends before its name is read fails the read, with ENOENT or ESRCH
  const threadNames = await Promise.all(
    threadIDs.map((threadID) => toSettledResult(readThreadName(threadID))),
  );

  return new Set(
    threadIDs.filter((_, index) => {
      const threadName = threadNames[index];

      return threadName?.status === 'fulfilled' && threadName.value === mainThreadName;
    }),
  );
}

function readThreadName(threadID: string): Promise<string> {
  return readFile(`/proc/self/task/${threadID}/comm`, 'utf8');
}
