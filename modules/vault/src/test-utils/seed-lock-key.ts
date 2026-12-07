import invariant from 'tiny-invariant';
import { readVaultLock } from '../lock/read-vault-lock';
import { writePasskeySetup } from '../lock/write-passkey-setup';
import { writeVaultSalt } from '../lock/write-vault-salt';
import type { VaultContext } from '../types';
import type { TestLockClient } from './create-test-lock-client';
import { createTestLockClient } from './create-test-lock-client';

type PasskeyWrap = Parameters<TestLockClient['wrapCopy']>[0];

export interface SeededLockKey {
  readonly lock: TestLockClient;

  // The PRF output, the vault salt and the credential that wrapped the passkey's copy. The output
  // depends on the credential and the salt, as a real authenticator's does.
  readonly wrapOf: (credentialID: string) => PasskeyWrap;

  // stores a copy for one more live passkey, as a later setup does
  readonly addCopy: (credentialID: string) => Promise<void>;
}

// Gives the vault a lock key pair, a recovery copy and a copy for the live passkey, the way the
// setup call stores them, with no tap. A test of a call that opens a sealed entry starts from it.
export async function seedLockKey(
  context: VaultContext,
  credentialID: string,
): Promise<SeededLockKey> {
  await writeVaultSalt(context);

  const made = await readVaultLock(context.log.writer.db);

  invariant(made !== null, 'the vault has a salt');

  const salt = made.salt;

  const lock = await createTestLockClient();

  const wrapOf = (holder: string): PasskeyWrap => ({
    prfOutput: new Bun.CryptoHasher('sha256')
      .update(`${holder}:${salt}`)
      .digest()
      .toBase64({ alphabet: 'base64url', omitPadding: true }),
    salt,
    credentialID: holder,
  });

  const first = await writePasskeySetup(context, {
    credentialID,
    copy: await lock.wrapCopy(wrapOf(credentialID)),
    first: {
      publicKey: lock.publicKey,
      recoveryCopy: await lock.wrapRecoveryCopy({ code: new Uint8Array(32).fill(21), salt }),
    },
    boundLockKey: null,
    guard: () => Promise.resolve(true),
  });

  invariant(first.kind === 'set_up', `the first setup is stored, not ${first.kind}`);

  return {
    lock,
    wrapOf,
    addCopy: async (holder) => {
      const current = await readVaultLock(context.log.writer.db);

      const added = await writePasskeySetup(context, {
        credentialID: holder,
        copy: await lock.wrapCopy(wrapOf(holder)),
        boundLockKey: current?.lockKey ?? null,
        guard: () => Promise.resolve(true),
      });

      invariant(added.kind === 'set_up', `the copy is stored, not ${added.kind}`);
    },
  };
}
