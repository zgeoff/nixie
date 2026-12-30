import type { ResumeResult } from '../kernel-parts.ts';
import type { ActionID } from '../types.ts';
import { FORGOTTEN_REASON } from './constants.ts';
import type { ActDeps } from './types.ts';
import { UnresolvedCommitError } from './unresolved-commit-error.ts';

// How often a prepared approval looks again for who asked.
const RETRY_MS = 250;

interface PreparedApproval {
  readonly actionID: ActionID;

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
  context: Pick<ActDeps['context'], 'signal' | 'clock'>,
  approval: PreparedApproval,
  write: () => Promise<ResumeResult>,
): Promise<ResumeResult> {
  const signal = AbortSignal.any([context.signal, approval.runSignal]);

  let result = await writeIfResolved(write);

  // An unclaimed approval is held at its next try, so only a claimed one waits for long.
  if (result === null && approval.isClaimed) {
    approval.onWaiting?.();
  }

  while (result === null && !signal.aborted) {
    await context.clock.sleep(RETRY_MS, signal);

    if (!signal.aborted) {
      result = await writeIfResolved(write);
    }
  }

  if (result !== null) {
    return result;
  }

  return approval.runSignal.aborted && !context.signal.aborted
    ? { kind: 'failed', actionID: approval.actionID, reason: FORGOTTEN_REASON }
    : { kind: 'not-run', result: { kind: 'stopped', hasBegun: approval.isClaimed } };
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
