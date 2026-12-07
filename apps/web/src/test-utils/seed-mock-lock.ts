import { deriveWrapKey } from '../lock/derive-wrap-key';
import { wrapLockCopy } from '../lock/wrap-lock-copy';
import { store } from '../mocks/store';
import { vaultStore } from '../mocks/vault-store';

export interface MockLockHolder {
  readonly credentialID: string;

  // the passkey's PRF output on the vault salt, as base64url
  readonly prfOutput: string;
}

export interface MockLockInput {
  // the vault salt as base64url, which the test asked each passkey for its PRF output on
  readonly salt: string;
  readonly holders: readonly MockLockHolder[];

  // the 32 bytes of the recovery code
  readonly recoveryCode: Uint8Array<ArrayBuffer>;
}

export interface SeededMockLock {
  // locks the entry the way the server does with no tap: a new entry key, sealed to the public key
  readonly sealEntry: (account: string) => Promise<void>;
}

// Gives the mock vault a lock key pair, a recovery copy and a lock copy for each holder, each
// wrapped the way the web client wraps it, and marks each holder's listed passkey. The mock keeps
// no private key, so a test opens an entry only through a copy.
export async function seedMockLock(input: MockLockInput): Promise<SeededMockLock> {
  const pair = await crypto.subtle.generateKey(
    {
      name: 'RSA-OAEP',
      modulusLength: 3072,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['encrypt', 'decrypt'],
  );

  const spki = await crypto.subtle.exportKey('spki', pair.publicKey);
  const exported = await crypto.subtle.exportKey('pkcs8', pair.privateKey);

  const privateKey = new Uint8Array(exported);

  const recoveryKey = await deriveWrapKey(input.recoveryCode, input.salt, 'recovery');

  await vaultStore.lockKeys.create({
    publicKey: new Uint8Array(spki).toBase64({ alphabet: 'base64url', omitPadding: true }),
    salt: input.salt,
    recoveryCopy: await wrapLockCopy(privateKey, recoveryKey, 'recovery'),
  });

  for (const holder of input.holders) {
    const key = await deriveWrapKey(
      Uint8Array.fromBase64(holder.prfOutput, { alphabet: 'base64url' }),
      input.salt,
      'copy',
    );

    await vaultStore.lockCopies.create({
      credentialID: holder.credentialID,
      wrapped: await wrapLockCopy(privateKey, key, holder.credentialID),
    });

    const row = store.passkeyRows.findFirst((query) =>
      query.where({ credentialID: holder.credentialID }),
    );

    if (row !== undefined) {
      await store.passkeyRows.update(row, {
        data: (draft) => {
          draft.hasLockCopy = true;
        },
      });
    }
  }

  return {
    sealEntry: async (account) => {
      const entry = vaultStore.entries.findFirst((query) => query.where({ account }));

      if (entry === undefined) {
        throw new Error(`the mock vault holds no entry ${account}`);
      }

      const entryKey = crypto.getRandomValues(new Uint8Array(32));

      const sealed = await crypto.subtle.encrypt({ name: 'RSA-OAEP' }, pair.publicKey, entryKey);

      await vaultStore.entries.update(entry, {
        data: (draft) => {
          draft.isLocked = true;

          draft.sealedEntryKey = new Uint8Array(sealed).toBase64({
            alphabet: 'base64url',
            omitPadding: true,
          });

          draft.entryKey = entryKey.toBase64({ alphabet: 'base64url', omitPadding: true });
        },
      });
    },
  };
}
