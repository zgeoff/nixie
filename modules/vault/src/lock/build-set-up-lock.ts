import { done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { parseLockPublicKey } from './cipher/parse-lock-public-key.ts';
import { LOCK_IMPACT } from './constants.ts';
import { lockInputs } from './lock-inputs.ts';
import { LOCKS_PROJECTION } from './locks-projection.ts';
import { readLockSalt } from './read-lock-salt.ts';
import type { Entries, LockOptions, LocksKit } from './types.ts';
import { writeEndedCopies } from './write-ended-copies.ts';
import { writeIdlePairEnd } from './write-idle-pair-end.ts';
import { writeLockCopy } from './write-lock-copy.ts';
import { writeLockSetUp } from './write-lock-set-up.ts';

const SENTENCES = {
  'has-lock': 'Locks are set up already.',
  'missing-record':
    'nixie can’t read one of its records of your locks, so it can’t tell whether they are set up. Restart nixie to read it again. If that doesn’t help, Status shows the fault.',
  'bad-key': 'That is no RSA public key of 3072 bits or more.',
  'no-passkey': 'No passkey of yours has that ID.',
} as const;

export function buildSetUpLock(kit: LocksKit, entries: Entries, options: LockOptions) {
  return kit.operation({
    description:
      'Sets up locks: keeps the public half of a key pair that your browser made, with its private half encrypted for one passkey and for a recovery code.',
    input: lockInputs.setUp,
    output: z.object({ publicKeyDigest: z.string(), recoveryVersion: z.number() }),
    refusal: z.object({ kind: z.enum(['has-lock', 'missing-record', 'bad-key', 'no-passkey']) }),
    describeRefusal: (refusal) => SENTENCES[refusal.kind],
    secret: { input: ['copy', 'recoveryCopy'] },
    impact: () => LOCK_IMPACT,
    describe: () => ({ sentence: 'Set up locks', fields: [] }),
    apply: async (tx, input) => {
      const publicKey = parseLockPublicKey(input.publicKey);

      if (publicKey === null) {
        return refuse({ kind: 'bad-key' as const });
      }

      const isLive = await options.isPasskeyLive(tx.wired, input.passkeyID);

      if (!isLive) {
        return refuse({ kind: 'no-passkey' as const });
      }

      // The worker that does this waits while nixie is held.
      await writeEndedCopies(tx, options);
      await writeIdlePairEnd(tx, entries);

      const pair = await tx.db.selectFrom('vault_lock_pair').select('event_id').executeTakeFirst();
      const isWhole = await tx.readIsWhole([LOCKS_PROJECTION.name]);

      // While the projection lacks an event, a pair that seems gone may come back beside a new one.
      if (pair === undefined && !isWhole) {
        return refuse({ kind: 'missing-record' as const });
      }

      if (pair !== undefined) {
        return refuse({ kind: 'has-lock' as const });
      }

      await writeLockSetUp(tx, {
        publicKey,
        salt: readLockSalt(tx),
        recoveryCopy: input.recoveryCopy,
      });

      await writeLockCopy(tx, input);

      return done({ publicKeyDigest: publicKey.digest, recoveryVersion: 1 });
    },
  });
}
