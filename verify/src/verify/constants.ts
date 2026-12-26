import type { WaitClock } from './types.ts';

export const refusalHint =
  'This target refuses the command. Leave it undone, name the command you needed in `--not-reached` of `done`, and report it: add the triage label to the pull request, or report it to the owner.';

export const monotonicClock: WaitClock = {
  nowMs: () => performance.now(),
  sleep: (durationMs) => Bun.sleep(durationMs),
};
