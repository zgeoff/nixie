import type { WriteTx } from '@heynixie/kernel';
import { SIGN_IN_KINDS, SIGN_IN_SUBJECT_TYPE } from '../constants.ts';
import type { ModelsScope } from '../types.ts';
import { readSignIn } from './read-sign-in.ts';

interface FailedSignIn {
  readonly provider: string;
  readonly subjectID: string;
  readonly reason: string;
}

// Ends the sign-in with its reason, unless another has begun. It drops the code and the handle, so
// neither can finish the sign-in later.
export async function writeFailed(tx: WriteTx<ModelsScope>, failed: FailedSignIn): Promise<void> {
  const current = await readSignIn(tx, failed.provider);

  if (current?.subjectID !== failed.subjectID || current.state === 'failed') {
    return;
  }

  await tx.dropWords({ type: SIGN_IN_SUBJECT_TYPE, id: failed.subjectID });

  await tx.append({
    kind: SIGN_IN_KINDS.failed,
    subject: { type: SIGN_IN_SUBJECT_TYPE, id: failed.subjectID },
    references: [{ role: 'copies', target: { type: 'kernel.action', id: current.actionID } }],
    clear: { provider: failed.provider, actionID: current.actionID },
    payload: { reason: failed.reason },
  });
}
