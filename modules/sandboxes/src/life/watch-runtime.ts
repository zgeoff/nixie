import { RUNTIME_WAIT_MS } from '../constants.ts';
import type { SandboxLife } from './types.ts';
import { waitWithin } from './wait-within.ts';
import { writeFailure } from './write-failure.ts';

interface WatchedStep {
  readonly sandboxID: string;
  readonly doing: 'create' | 'wake';

  // <owner>.<name>, such as press.run.
  readonly kind: string;
}

// Reports a create or a wake that the runtime refused, or did not answer within its time limit. It
// watches the runtime and no caller, because a caller's own limit can end just before this one, and
// its end looks the same as a caller who gave up.
export async function watchRuntime(
  life: SandboxLife,
  step: WatchedStep,
  work: Promise<unknown>,
): Promise<void> {
  try {
    await waitWithin(work, {
      clock: life.clock,
      limitMs: RUNTIME_WAIT_MS,
      signal: life.stopping,
    });
  } catch (error) {
    if (!life.stopping.aborted) {
      writeFailure(life, { ...step, error });
    }
  }
}
