import { done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { LOCK_IMPACT } from './constants.ts';
import { lockInputs } from './lock-inputs.ts';
import { readHasPair } from './read-has-pair.ts';
import type { LockOptions, LocksKit } from './types.ts';
import { writeLockCopy } from './write-lock-copy.ts';

const SENTENCES = {
  stale: 'The locks changed since that copy was made.',
  'no-passkey': 'No passkey of yours has that ID.',
} as const;

export function buildAddLockCopy(kit: LocksKit, options: LockOptions | null) {
  return kit.operation({
    description:
      'Gives a passkey a copy of the key that opens your locks, which your browser encrypted for that passkey.',
    input: lockInputs.addCopy,
    output: z.object({ passkeyID: z.string() }),
    refusal: z.object({ kind: z.enum(['stale', 'no-passkey']) }),
    describeRefusal: (refusal) => SENTENCES[refusal.kind],
    secret: { input: ['copy'] },
    impact: () => LOCK_IMPACT,
    describe: () => ({ sentence: 'Let one more passkey open your locks', fields: [] }),
    apply: async (tx, input) => {
      const hasPair = await readHasPair(tx, input.publicKeyDigest);

      if (!hasPair) {
        return refuse({ kind: 'stale' as const });
      }

      const isLive = await options?.isPasskeyLive(tx.wired, input.passkeyID);

      if (isLive !== true) {
        return refuse({ kind: 'no-passkey' as const });
      }

      await writeLockCopy(tx, input);

      return done({ passkeyID: input.passkeyID });
    },
  });
}
