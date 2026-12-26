import type { KernelParts, KernelWriteTx } from '../kernel-parts.ts';
import { pickRestartedExpiry } from './decisions/pick-restarted-expiry.ts';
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
  const expiry = pickRestartedExpiry(row, later.untilMs);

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
