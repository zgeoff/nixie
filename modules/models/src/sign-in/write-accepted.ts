import type { WriteTx } from '@heynixie/kernel';
import type { SecretHandle } from '@heynixie/secrets';
import { SIGN_IN_SUBJECT_TYPE } from '../constants.ts';
import { writeConnected } from '../providers/write-connected.ts';
import type { ModelsScope } from '../types.ts';
import { pickOverReason } from './pick-over-reason.ts';
import { readSignIn } from './read-sign-in.ts';
import { writeFailed } from './write-failed.ts';

interface AcceptedSignIn {
  readonly provider: string;
  readonly credential: SecretHandle;
  readonly subjectID: string;
  readonly token: string;
  readonly account: string;
}

// Keeps the token and drops the code, in one commit. The old sign-in works until then. It keeps
// nothing when the sign-in ended while the provider answered.
export async function writeAccepted(
  tx: WriteTx<ModelsScope>,
  accepted: AcceptedSignIn,
): Promise<void> {
  const current = await readSignIn(tx, accepted.provider);

  if (current?.subjectID !== accepted.subjectID || current.state !== 'waiting') {
    return;
  }

  // The provider answered too late, and the page already says that the code ran out.
  if (current.endsAtMs <= tx.nowMs) {
    await writeFailed(tx, {
      provider: accepted.provider,
      subjectID: accepted.subjectID,
      reason: pickOverReason('waiting'),
    });

    return;
  }

  await tx.dropWords({ type: SIGN_IN_SUBJECT_TYPE, id: accepted.subjectID });

  const list = await accepted.credential.list(tx);

  await writeConnected(tx, {
    provider: accepted.provider,
    credential: accepted.credential,
    ref: list.kept.at(-1)?.ref ?? null,
    key: accepted.token,
    label: 'a sign-in with a code',
    by: 'you',
    actionID: current.actionID,
    account: accepted.account,
  });
}
