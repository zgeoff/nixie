import type { VaultContext, VaultTables } from '../types';

// The PRF input for an entry's checks: the salt that its wrappers hold, or, for an entry with none,
// the keyed salt that its lock will store. The salt is public, and a key makes it unguessable from
// the account alone.
export async function readPRFSalt(context: VaultContext, account: string): Promise<string> {
  const stored = await context.log.writer.db
    .$extendTables<VaultTables>()
    .selectFrom('locked_wrappers')
    .innerJoin('vault_entries', 'vault_entries.entry_id', 'locked_wrappers.entry_id')
    .select('locked_wrappers.salt')
    .where('vault_entries.account', '=', account)
    .executeTakeFirst();

  if (stored !== undefined) {
    return stored.salt;
  }

  const signature = await crypto.subtle.sign(
    'HMAC',
    context.bindingKey,
    new TextEncoder().encode(`locked_salt:${account}`),
  );

  return new Uint8Array(signature).toBase64({ alphabet: 'base64url' });
}
