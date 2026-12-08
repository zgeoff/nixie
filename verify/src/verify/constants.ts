import { z } from 'zod';
import type { WaitClock } from './types';

// The prod reads leave out each record's and each task's content, which is the owner's data.
export const taskListSchema = z.object({ tasks: z.array(z.unknown()) });
export const prodReadPaths = ['/rpc/conversation/read', '/rpc/tasks/list'] as const;

export const refusalHint =
  'This target refuses the command. Leave it undone, name the command you needed in `--not-reached` of `done`, and report it: add the triage label to the pull request, or report it to the owner.';

export const monotonicClock: WaitClock = {
  nowMs: () => performance.now(),
  sleep: (durationMs) => Bun.sleep(durationMs),
};
