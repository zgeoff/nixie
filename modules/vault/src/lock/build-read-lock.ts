import { done } from '@heynixie/kernel';
import type { Impact } from '@heynixie/kernel';
import { z } from 'zod';
import { readLockView } from './read-lock-view.ts';
import type { Entries, LockOptions, LocksKit } from './types.ts';

const READ_IMPACT: Impact = {
  changesData: false,
  undoable: true,
  destinations: [],
  widensAccess: false,
};

const heldCopy = z.object({ passkeyID: z.string(), copy: z.string() });

// What the page of the locks shows and works with. Every copy is encrypted.
const lockView = z.object({
  salt: z.string(),

  // SubjectPublicKeyInfo, in base64url.
  publicKey: z.string(),
  publicKeyDigest: z.string(),
  copies: z.array(heldCopy).readonly(),
  recoveryCopy: z.string(),
  recoveryVersion: z.int(),

  // How many secrets are locked.
  locked: z.int(),
});

// The log keeps nothing of the lock from a read, so no copy outlives the change that replaces it.
export function buildReadLock(
  kit: LocksKit,
  entries: Pick<Entries, 'listSealed'>,
  options: Pick<LockOptions, 'isPasskeyLive'>,
) {
  return kit.operation({
    description:
      'Gives what nixie keeps of your locks, each part public or encrypted, and how many secrets are locked. lock is null while no locks are set up.',
    input: z.object({}),
    output: z.object({ lock: lockView.nullable() }),
    secret: { output: ['lock'] },
    impact: () => READ_IMPACT,
    describe: () => ({ sentence: 'Read your locks', fields: [] }),
    apply: async (tx) => done({ lock: await readLockView(tx, entries, options) }),
  });
}
