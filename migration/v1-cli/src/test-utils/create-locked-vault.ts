import { createV1Kept } from '@heynixie/v1-import/test-utils';
import { buildV1VaultContents } from '@heynixie/v1-vault/test-utils';
import { buildEarlierLock, createTestLockClient } from '@heynixie/vault/test-utils';
import invariant from 'tiny-invariant';

// A vault with one locked entry, whose lock the source's passkey opens. The passkey's ID stands for
// what a tap of it derives.
export async function createLockedVault(
  deploymentKeyText: string,
  credentialID: string,
  nowMs: number,
) {
  const earlier = buildEarlierLock();
  const client = createTestLockClient();
  const recoveryCopy = earlier.lock.recoveryCopy;

  invariant(recoveryCopy !== null, 'the earlier lock has a recovery copy');

  const recovery = { kind: 'recovery', code: earlier.code } as const;
  const privateKey = client.openCopy(recoveryCopy, recovery, earlier.lock.salt);

  invariant(privateKey, 'the code opens the recovery copy');

  const passkey = { kind: 'passkey', passkeyID: credentialID } as const;

  const contents = buildV1VaultContents({
    entries: [
      {
        entryID: earlier.sealed.boundTo,
        account: 'a7q2m9x4kd',
        label: 'Seed merchant',
        username: 'marlow',
        secret: earlier.sealed.value,
        lockedWith: earlier.sealed.key,
      },
    ],
    lock: earlier.lock,
    copies: [{ credentialID, copy: client.sealCopy(privateKey, passkey, earlier.lock.salt) }],
    fromSequence: 300,
    atMs: nowMs - 86_400_000,
  });

  const keys = await Promise.all(
    [...contents.kept].map(async ([keyID, kept]) => ({
      keyID,
      wrapped: await createV1Kept({ deploymentKeyText, keyID, ...kept }),
    })),
  );

  return { ...contents, keys };
}
