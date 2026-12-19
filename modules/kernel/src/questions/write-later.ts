import type { KernelParts, KernelWriteTx } from '../kernel-parts.ts';
import type { Expiry } from './decisions/pick-expiry.ts';
import { pickExpiry } from './decisions/pick-expiry.ts';
import { QUESTION_SCHEMAS } from './question-schemas.ts';
import type { QuestionRow } from './types.ts';

interface Later {
  readonly untilMs: number;
  readonly note: string | undefined;
}

// Puts the question off. It stays open, its time to answer starts again when it comes back, and the
// asker hears now and again then. The operation's own deadline doesn't move.
export async function writeLater(
  ktx: KernelWriteTx,
  parts: KernelParts,
  row: QuestionRow,
  later: Later,
): Promise<void> {
  const expiry = pickLaterExpiry(row, later.untilMs);

  // The note is the user's own words, so it stays sealed, and a forget of the action erases it.
  await ktx.append({
    kind: 'kernel.question-put-off',
    subject: { type: 'kernel.question', id: row.question_id },
    references: [{ role: 'copies', target: { type: 'kernel.action', id: row.action_id } }],
    clear: {
      untilMs: later.untilMs,
      expiresAtMs: expiry?.atMs ?? null,
      expirySource: expiry?.source ?? null,
    },
    payload: later.note === undefined ? {} : { note: later.note },
  });

  const actionID = QUESTION_SCHEMAS.actionID.parse(row.action_id);

  await parts().notices.take(ktx, actionID);
  await parts().notices.notifyLate(ktx, actionID);
}

// The policy's limit is a length of time, counted from when the question was last put to the user.
function pickLaterExpiry(row: QuestionRow, untilMs: number): Expiry | null {
  const askedAtMs = row.later_until_ms ?? row.raised_at_ms;

  const policyAtMs =
    row.expires_at_ms === null || row.expiry_source !== 'policy'
      ? null
      : untilMs + row.expires_at_ms - askedAtMs;

  return pickExpiry({ operationAtMs: row.deadline_ms, policyAtMs });
}
