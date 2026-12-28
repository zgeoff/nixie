import type { ResumeResult } from '../kernel-parts.ts';
import type { ActDeps } from './types.ts';
import { UnresolvedCommitError } from './unresolved-commit-error.ts';

// How often a prepared approval looks again for who asked.
const RETRY_MS = 250;

interface PreparedApproval {
  // Aborts when the action is forgotten.
  readonly runSignal: AbortSignal;

  // The approval closed its question before its prepare.
  readonly isClaimed: boolean;

  // Hears that a claimed approval now waits, so a loop that gave it can go on.
  readonly onWaiting: (() => void) | null;
}

// A claimed question can't reopen, and a second prepare could repeat work outside nixie. So a commit
// that can't resolve who asked waits here, keeping nothing, and is judged again once it can. A forget
// or a stop of the work ends the wait, and a host that stops leaves the action begun.
export async function writeOnceResolved(
  deps: ActDeps,
  approval: PreparedApproval,
  write: () => Promise<ResumeResult>,
): Promise<ResumeResult> {
  const signal = AbortSignal.any([deps.context.signal, approval.runSignal]);

  let result = await writeIfResolved(write);

  // An unclaimed approval is held at its next try, so only a claimed one waits for long.
  if (result === null && approval.isClaimed) {
    approval.onWaiting?.();
  }

  while (result === null && !deps.context.signal.aborted) {
    await deps.context.clock.sleep(RETRY_MS, signal);

    result = await writeIfResolved(write);
  }

  return result ?? { kind: 'not-run', result: { kind: 'stopped', hasBegun: approval.isClaimed } };
}

// Gives null when the commit found who asked unresolved.
async function writeIfResolved(write: () => Promise<ResumeResult>): Promise<ResumeResult | null> {
  try {
    return await write();
  } catch (error) {
    if (error instanceof UnresolvedCommitError) {
      return null;
    }

    throw error;
  }
}
