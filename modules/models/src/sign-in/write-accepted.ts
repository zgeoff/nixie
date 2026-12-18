import type { WriteTx } from '@heynixie/kernel';
import type { SecretHandle } from '@heynixie/secrets';
import type { ModelsScope } from '../types.ts';
import { SIGN_IN_KINDS } from './constants.ts';
import { writeClosed } from './write-closed.ts';

export interface Accepted {
  readonly token: string;
  readonly account: string;
}

// Keeps the new sign-in in the place of the old one, and erases the code, in one commit.
export async function writeAccepted(
  tx: WriteTx<ModelsScope>,
  logins: SecretHandle,
  subjectID: string,
  accepted: Accepted,
): Promise<void> {
  const isCurrent = await writeClosed(tx, subjectID);

  if (!isCurrent) {
    return;
  }

  const before = await logins.list(tx);

  await logins.put(tx, { value: accepted.token, label: accepted.account });

  for (const old of before.kept) {
    await logins.remove(tx, old.ref);
  }

  await tx.append({ kind: SIGN_IN_KINDS.accepted, subject: tx.newSubject('models.login') });
}
