import { done, refuse } from '@heynixie/kernel';
import { z } from 'zod';
import { LOCK_IMPACT } from './constants.ts';
import { lockInputs } from './lock-inputs.ts';
import { readHasPair } from './read-has-pair.ts';
import type { LocksKit } from './types.ts';
import { writeRecoveryCopy } from './write-recovery-copy.ts';

export function buildReplaceRecoveryCopy(kit: LocksKit) {
  return kit.operation({
    description:
      'Replaces the recovery code of your locks: keeps the copy that your browser encrypted for the new code, and forgets the one before.',
    input: lockInputs.replaceRecoveryCopy,
    output: z.object({ recoveryVersion: z.number() }),
    refusal: z.object({ kind: z.literal('stale') }),
    describeRefusal: () => 'The recovery code changed since that copy was made.',
    secret: { input: ['recoveryCopy'] },
    impact: () => LOCK_IMPACT,
    describe: () => ({ sentence: 'Replace the recovery code of your locks', fields: [] }),
    apply: async (tx, input) => {
      const hasPair = await readHasPair(tx, input.publicKeyDigest);

      const recovery = await tx.db
        .selectFrom('secrets_recovery_copy')
        .select('version')
        .executeTakeFirst();

      if (!hasPair || recovery?.version !== input.replaces) {
        return refuse({ kind: 'stale' as const });
      }

      return done({ recoveryVersion: await writeRecoveryCopy(tx, input.recoveryCopy) });
    },
  });
}
