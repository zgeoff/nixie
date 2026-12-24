import type { WriteTx } from '@heynixie/kernel';
import { SIGN_IN_KINDS, SIGN_IN_SUBJECT_TYPE } from '../constants.ts';
import type { ModelsScope, StartedSignIn } from '../types.ts';
import { pickOverReason } from './pick-over-reason.ts';
import { readSignIn } from './read-sign-in.ts';
import { writeFailed } from './write-failed.ts';

// No code lasts longer, whatever its provider says.
const LONGEST_MS = 15 * 60_000;

// Keeps the code that the provider gave, unless a disconnect or a forget ended the sign-in while the
// provider answered.
export async function writeStarted(
  tx: WriteTx<ModelsScope>,
  provider: string,
  subjectID: string,
  started: StartedSignIn,
): Promise<void> {
  const asked = await readSignIn(tx, provider);

  if (asked?.subjectID !== subjectID || asked.state !== 'asked') {
    return;
  }

  // The provider answered too late, and the user may have pressed on.
  if (asked.endsAtMs <= tx.nowMs) {
    await writeFailed(tx, { provider, subjectID, reason: pickOverReason('asked') });

    return;
  }

  await tx.append({
    kind: SIGN_IN_KINDS.started,
    subject: { type: SIGN_IN_SUBJECT_TYPE, id: asked.subjectID },
    references: [{ role: 'copies', target: { type: 'kernel.action', id: asked.actionID } }],
    clear: {
      provider,
      actionID: asked.actionID,
      everyMs: started.everyMs,
      expiresAtMs: tx.nowMs + Math.min(started.lastsMs, LONGEST_MS),

      // An export of the log leaves out the payload of an event that says it holds a secret.
      secret: true,
    },
    payload: { address: started.address, code: started.code, handle: started.handle },
  });
}
