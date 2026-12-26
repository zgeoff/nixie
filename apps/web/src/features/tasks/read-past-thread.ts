import { runRead } from '../../system/act/run-read.ts';
import type { NixieClient } from '../../system/types.ts';
import { pickRunAt } from './pick-run-at.ts';

// The thread of the ended run that the task was in at the time, or null when no ended run was open
// then, such as for the run it is in now. It reads on, the newest run first, until it finds one.
export async function readPastThread(
  nixie: NixieClient,
  taskID: string,
  atMs: number,
): Promise<string | null> {
  let cursor: string | null | undefined;

  while (cursor !== null) {
    const page = await runRead(nixie, 'tasks.runs', {
      taskID,
      since: atMs,
      ...(cursor === undefined ? {} : { cursor }),
    });

    const run = pickRunAt(page.runs, atMs);

    if (run !== null) {
      return run.threadID;
    }

    cursor = page.cursor;
  }

  return null;
}
