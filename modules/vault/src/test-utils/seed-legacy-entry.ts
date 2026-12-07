import type { PRFUnlock } from '@heynixie/contract';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { buildSecretContext } from '../lock/build-secret-context';
import { buildWrapperContext } from '../lock/build-wrapper-context';
import { deriveWrappingKey } from '../lock/derive-wrapping-key';
import { encryptText } from '../lock/encrypt-text';
import { readPRFSalt } from '../lock/read-prf-salt';
import { writeKeysDestroyed } from '../lock/write-keys-destroyed';
import { vaultLockChangedCodec } from '../record/vault-lock-changed-codec';
import { readSealedValue } from '../seal/read-sealed-value';
import { removeKeyMarks } from '../seal/remove-key-marks';
import { removeKeyRows } from '../seal/remove-key-rows';
import { writeSealedValue } from '../seal/write-sealed-value';
import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext, VaultTables } from '../types';

// Locks an unlocked entry for its own passkeys, a state that no call makes: a wrapper holds the
// entry's key for each credential, under the entry's own salt. It returns each credential's PRF
// output, the SHA-256 of its credential ID, a colon and that salt as base64url, in the order given.
export async function seedLegacyEntry(
  context: VaultContext,
  account: string,
  credentialIDs: readonly string[],
): Promise<PRFUnlock[]> {
  const row = await readEntryByAccount(context.log.writer.db, account);

  invariant(row !== undefined && row.is_locked === 0, 'the entry exists and is not locked');

  const secret = await readSealedValue(context.log, row.secret_key_id, 'secret');

  invariant(secret !== null, 'the entry holds its secret');

  const salt = await readPRFSalt(context, account);

  const secretKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);

  const exported = await crypto.subtle.exportKey('raw', secretKey);

  const raw = new Uint8Array(exported).toBase64({ alphabet: 'base64url' });

  const sealed = await encryptText(secretKey, buildSecretContext(row.entry_id), secret);
  const secretKeyID = await writeSealedValue(context, 'locked_secret', sealed);

  const wrappers: { credentialID: string; keyID: string; output: string }[] = [];

  for (const credentialID of credentialIDs) {
    const output = new Bun.CryptoHasher('sha256')
      .update(`${credentialID}:${salt}`)
      .digest()
      .toBase64({ alphabet: 'base64url' });

    const wrappingKey = await deriveWrappingKey(output, salt, row.entry_id);

    const wrapped = await encryptText(
      wrappingKey,
      buildWrapperContext(row.entry_id, credentialID),
      raw,
    );

    wrappers.push({
      credentialID,
      keyID: await writeSealedValue(context, 'locked_wrapper', wrapped),
      output,
    });
  }

  await withWriteTransaction(context.log.writer, async (tx) => {
    await tx
      .$extendTables<VaultTables>()
      .insertInto('locked_wrappers')
      .values(
        wrappers.map((wrapper) => ({
          entry_id: row.entry_id,
          credential_id: wrapper.credentialID,
          key_id: wrapper.keyID,
          salt,
        })),
      )
      .execute();

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: vaultLockChangedCodec.kind,
        definitions: context.definitions(),
        payload: vaultLockChangedCodec.encode({
          entryID: row.entry_id,
          isLocked: true,
          secretKeyID,
          version: row.version + 1,
        }),
      },
    ]);

    await removeKeyMarks(tx, [secretKeyID, ...wrappers.map((wrapper) => wrapper.keyID)]);
  });

  await removeKeyRows(context, [row.secret_key_id]);
  await writeKeysDestroyed(context, { entryID: row.entry_id, cause: 'lock' }, []);

  return wrappers.map((wrapper) => ({
    credentialID: wrapper.credentialID,
    output: wrapper.output,
  }));
}
