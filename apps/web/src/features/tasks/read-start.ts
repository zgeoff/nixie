import { runRead } from '../../system/act/run-read.ts';
import type { NixieClient } from '../../system/types.ts';
import type { TaskRun } from './types.ts';

export interface StartRequest {
  readonly taskID: string;
  readonly threadID: string;
}

// The newest ended start of a task on one of its threads, with its whole report, or null when the task
// has none there. A thread's ID doesn't name its start, so this looks through the task's starts, from
// the newest on.
export async function readStart(
  nixie: NixieClient,
  request: StartRequest,
): Promise<TaskRun | null> {
  const place: { cursor: string | null } = { cursor: null };

  do {
    const page = await runRead(nixie, 'tasks.runs', {
      taskID: request.taskID,
      ...(place.cursor === null ? {} : { cursor: place.cursor }),
    });

    const found = page.runs.find((run) => run.threadID === request.threadID);

    if (found !== undefined) {
      const whole = await runRead(nixie, 'tasks.runs', { runID: found.runID });

      return whole.runs[0] ?? found;
    }

    place.cursor = page.cursor;
  } while (place.cursor !== null);

  return null;
}
