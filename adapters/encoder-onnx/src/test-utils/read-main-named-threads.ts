import { readFile, readdir } from 'node:fs/promises';
import { readOptionalText } from '@zgeoff/std';

// The IDs of this process's threads that carry its main thread's name. A native thread takes the
// name of the thread that starts it, and Bun names each worker and helper thread of its own.
export async function readMainNamedThreads(): Promise<ReadonlySet<string>> {
  const mainName = await readFile(`/proc/self/task/${process.pid}/comm`, 'utf8');
  const ids = await readdir('/proc/self/task');

  // a thread that ended since the listing has no name left to read
  const names = await Promise.all(ids.map((id) => readOptionalText(`/proc/self/task/${id}/comm`)));

  return new Set(ids.filter((_, index) => names[index] === mainName));
}
