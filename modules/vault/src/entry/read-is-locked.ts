import type { Entry, EntrySecrets, VaultReadTx } from '../types.ts';

// Whether only your passkey opens what the entry holds.
export async function readIsLocked(
  tx: Pick<VaultReadTx, 'wired'>,
  secrets: Pick<EntrySecrets, 'listSealed'>,
  entry: Pick<Entry, 'refs'>,
): Promise<boolean> {
  const all = await secrets.listSealed(tx);

  return all.sealed.some((secret) => entry.refs.includes(secret.ref));
}
