import { runRead } from '../../system/act/run-read.ts';
import type { NixieClient } from '../../system/types.ts';

// The thread that the task had at the time, or null when no run has ended since, as in the thread it
// has now. A message wakes a task that rests, so the thread is that of the first run to end after it.
export async function readPastThread(
  nixie: NixieClient,
  taskID: string,
  atMs: number,
): Promise<string | null> {
  let threadID: string | null = null;
  let cursor: string | null | undefined;

  // The runs come newest first.
  while (cursor !== null) {
    const page = await runRead(nixie, 'tasks.runs', {
      taskID,
      since: atMs,
      ...(cursor === undefined ? {} : { cursor }),
    });

    threadID = page.runs.at(-1)?.threadID ?? threadID;
    cursor = page.cursor;
  }

  return threadID;
}
