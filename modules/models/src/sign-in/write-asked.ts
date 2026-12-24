import type { ActionID, WriteTx } from '@heynixie/kernel';
import { SIGN_IN_KINDS, SIGN_IN_SUBJECT_TYPE } from '../constants.ts';
import type { ModelsScope } from '../types.ts';
import { readSignIn } from './read-sign-in.ts';

// How long nixie goes on asking for a code that doesn't come.
const ASKING_LASTS_MS = 60_000;

// Notes that the user asked for a code. It changes nothing while a sign-in is under way, because the
// user may be typing its code already.
export async function writeAsked(
  tx: WriteTx<ModelsScope>,
  provider: string,
  actionID: ActionID,
): Promise<void> {
  const last = await readSignIn(tx, provider);

  if (last !== null && last.state !== 'failed' && last.endsAtMs > tx.nowMs) {
    return;
  }

  if (last !== null) {
    await tx.dropWords({ type: SIGN_IN_SUBJECT_TYPE, id: last.subjectID });
  }

  await tx.append({
    kind: SIGN_IN_KINDS.asked,
    subject: tx.newSubject(SIGN_IN_SUBJECT_TYPE),
    references: [{ role: 'copies', target: { type: 'kernel.action', id: actionID } }],
    clear: { provider, actionID, expiresAtMs: tx.nowMs + ASKING_LASTS_MS },
  });
}
