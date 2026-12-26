import type { KernelWriteTx } from '../../kernel-parts.ts';
import type { SendRow, SendsDeps, UnknownReason } from '../types.ts';
import { readSendChecks } from './read-send-checks.ts';
import { readStanding } from './read-standing.ts';
import { writeSendOutcome, writeSendResult } from './write-send-outcome.ts';
import { writeUnknownQuestion } from './write-unknown-question.ts';

export interface Unresolved {
  readonly reason: UnknownReason;

  // What the service said last, for a send that a refusal ended. Left out, it said nothing.
  readonly words?: string;
}

const NO_ANSWER = 'it got no answer';

// Ends a send that may have gone, and that nothing nixie does can settle, as the send says: it fails,
// or the user is asked whether it happened.
export async function writeUnresolved(
  ktx: KernelWriteTx,
  deps: SendsDeps,
  row: SendRow,
  unresolved: Unresolved,
): Promise<void> {
  const standing = await readStanding(ktx, deps, row);

  if (standing.isForgotten) {
    await writeSendOutcome(ktx, deps, row, { kind: 'abandoned', by: 'forget', mayHaveGone: true });

    return;
  }

  if (row.when_unknown === 'fail') {
    await writeSendOutcome(ktx, deps, row, {
      kind: 'failed',
      reason: unresolved.words ?? NO_ANSWER,
      mayHaveGone: true,
    });

    return;
  }

  await ktx.append({
    kind: 'kernel.send-unknown',
    subject: { type: 'kernel.send', id: row.send_id },
    clear: {
      attempts: row.attempts,
      streak: row.unknown_streak,
      probeAtMs: null,
      reason: unresolved.reason,
    },
  });

  const checks = await readSendChecks(ktx, deps.context.log, row.send_id);

  await writeUnknownQuestion(ktx, deps, row, { why: unresolved.reason, probes: checks.probes });
  await writeSendResult(ktx, deps, row, { kind: 'unknown', attempts: row.attempts });
}
