import type { KernelWriteTx } from '../../kernel-parts.ts';
import { countScheduledTries } from '../count-scheduled-tries.ts';
import { pickRepeatStep } from '../decide/pick-repeat-step.ts';
import { pickRetryRule } from '../decide/pick-retry-rule.ts';
import { parseRetryRule } from '../parse-retry-rule.ts';
import type { Attempted, SendRow, SendsDeps } from '../types.ts';
import { writeNextTry } from './write-next-try.ts';
import { writeUnresolved } from './write-unresolved.ts';

// Settles a send that may have gone and has no probe. The row counts the latest unknown outcome in
// its streak.
export async function writeUnprobed(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  attempted: Attempted,
): Promise<void> {
  const step = pickRepeatStep({
    retry: pickRetryRule(parseRetryRule(row), attempted.send.retry),
    hasProbe: false,

    // An attempt that just ended has used the answer up.
    isAnswered: row.state !== 'attempting' && row.asked_midway_at_ms !== null,
    isRestored: row.is_restored === 1,
    streak: row.unknown_streak,
    attempts: countScheduledTries(row),
    tries: attempted.tries,
    keyFirstAttemptAtMs: row.key_first_attempt_at_ms ?? ktx.nowMs,
    nowMs: ktx.nowMs,
  });

  if (step.kind === 'give-up') {
    await writeUnresolved(ktx, deps, row, { reason: step.reason });

    return;
  }

  // One that the worker settles is recorded as unknown already.
  if (row.state === 'attempting') {
    await ktx.append({
      kind: 'kernel.send-unknown',
      subject: { type: 'kernel.send', id: row.send_id },
      clear: { attempts: row.attempts, streak: row.unknown_streak, probeAtMs: null, reason: null },
    });
  }

  await writeNextTry(ktx, deps, row, { atMs: step.atMs, isRefusal: false });
}
