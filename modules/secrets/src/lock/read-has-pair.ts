import type { LocksReadTx } from './types.ts';

// Whether the key pair of that digest is the one nixie holds now.
export async function readHasPair(
  tx: Pick<LocksReadTx, 'db'>,
  publicKeyDigest: string,
): Promise<boolean> {
  const pair = await tx.db
    .selectFrom('secrets_lock_pair')
    .select('event_id')
    .where('public_key_digest', '=', publicKeyDigest)
    .executeTakeFirst();

  return pair !== undefined;
}
