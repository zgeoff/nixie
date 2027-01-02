import type { WriteTx } from '@heynixie/kernel';
import type { ScopedHandle } from '@heynixie/secrets';
import { readAccount } from '../accounts/read-account.ts';
import { SIGN_IN_SUBJECT_TYPE } from '../constants.ts';
import { writeConnected } from '../providers/write-connected.ts';
import type { ModelsScope } from '../types.ts';
import { pickOverReason } from './pick-over-reason.ts';
import { readSignIn } from './read-sign-in.ts';
import { writeFailed } from './write-failed.ts';

interface AcceptedSignIn {
  readonly connectionID: string;
  readonly identity?: string | undefined;
  readonly credential: ScopedHandle;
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
  const current = await readSignIn(tx, accepted.connectionID);

  if (current?.subjectID !== accepted.subjectID || current.state !== 'waiting') {
    return;
  }

  // The provider answered too late, and the page already says that the code ran out.
  if (current.endsAtMs <= tx.nowMs) {
    await writeFailed(tx, {
      connectionID: accepted.connectionID,
      subjectID: accepted.subjectID,
      reason: pickOverReason('waiting'),
    });

    return;
  }

  const row = await readAccount(tx, accepted.connectionID);

  if (row === undefined || row.revision !== current.revision) {
    return;
  }

  if (row.ref !== null) {
    const before =
      row.account_event_id === null ? null : await tx.readPayload(row.account_event_id);

    if (
      accepted.identity === undefined ||
      before?.kind !== 'present' ||
      before.payload['identity'] !== accepted.identity
    ) {
      await writeFailed(tx, {
        connectionID: accepted.connectionID,
        subjectID: accepted.subjectID,
        reason: 'This sign-in could not confirm the same account. Connect a new account instead.',
      });

      return;
    }
  }

  await tx.dropWords({ type: SIGN_IN_SUBJECT_TYPE, id: accepted.subjectID });

  await writeConnected(tx, {
    connectionID: accepted.connectionID,
    credential: accepted.credential,
    ref: row.ref,
    revision: row.revision,
    identity: accepted.identity,
    key: accepted.token,
    actionID: current.actionID,
    account: accepted.account,
  });
}
