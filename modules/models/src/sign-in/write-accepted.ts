import type { WriteTx } from '@heynixie/kernel';
import type { SecretHandle } from '@heynixie/secrets';
import type { ModelsScope } from '../types.ts';
import { SIGN_IN_KINDS } from './constants.ts';
import { writeClosed } from './write-closed.ts';

export interface AcceptedSignIn {
  readonly provider: string;
  readonly subjectID: string;
  readonly token: string;
  readonly account: string;
}

// Keeps the new sign-in in the place of the old one, and erases the code, in one commit.
export async function writeAccepted(
  tx: WriteTx<ModelsScope>,
  keyring: SecretHandle,
  accepted: AcceptedSignIn,
): Promise<void> {
  const isCurrent = await writeClosed(tx, accepted.provider, accepted.subjectID);

  if (!isCurrent) {
    return;
  }

  const before = await keyring.list(tx);

  await keyring.put(tx, { value: accepted.token, label: accepted.account });

  for (const old of before.kept) {
    await keyring.remove(tx, old.ref);
  }

  await tx.append({
    kind: SIGN_IN_KINDS.accepted,
    subject: tx.newSubject('models.login'),
    clear: { provider: accepted.provider },
  });
}
