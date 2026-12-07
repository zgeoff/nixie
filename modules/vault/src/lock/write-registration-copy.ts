import type { RegistrationCopy } from '@heynixie/api';
import type { WriteTransaction } from '@heynixie/log/records';
import { writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultLockCopyAddedCodec } from '../record/vault-lock-copy-added-codec';
import { removeKeyMarks } from '../seal/remove-key-marks';
import type { VaultContext } from '../types';
import { probeCopyAllowance } from './probe-copy-allowance';
import { readLockCopyHolders } from './read-lock-copy-holders';

// Names a new passkey's lock copy in the transaction that registers it, and returns whether it did.
// It names one only while the registration is still allowed a copy, and the new passkey holds none.
// A false leaves the key marked.
export async function writeRegistrationCopy(
  context: VaultContext,
  tx: WriteTransaction,
  request: RegistrationCopy,
): Promise<boolean> {
  if (!(await probeCopyAllowance(context, tx, request))) {
    return false;
  }

  const holders = await readLockCopyHolders(tx);

  if (holders.has(request.credentialID)) {
    return false;
  }

  await writeRecordsInTransaction(tx, context.log, [
    {
      kind: vaultLockCopyAddedCodec.kind,
      definitions: context.definitions(),
      payload: vaultLockCopyAddedCodec.encode({
        credentialID: request.credentialID,
        keyID: request.keyID,
      }),
    },
  ]);

  await removeKeyMarks(tx, [request.keyID]);

  return true;
}
