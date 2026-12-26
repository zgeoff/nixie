import type { LocksReadTx } from './types.ts';

// Whether the passkey has a copy of the private half.
export async function readHasCopy(
  tx: Pick<LocksReadTx, 'db'>,
  passkeyID: string,
): Promise<boolean> {
  const copy = await tx.db
    .selectFrom('vault_lock_copies')
    .select('passkey_id')
    .where('passkey_id', '=', passkeyID)
    .executeTakeFirst();

  return copy !== undefined;
}
