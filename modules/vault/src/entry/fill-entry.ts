import type { BindingRef } from '@heynixie/credentials';
import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext } from '../types';
import { parseOrigins } from './parse-origins';
import type { VaultCredentials } from './reveal-entry';

// Hands the entry's secret to `hand` through the credential store, which checks the removal counter
// under the lock that a forget takes. A forgotten entry refuses with CredentialRemovedError, and an
// entry that is not there reads as null.
export async function fillEntry<Result>(
  context: VaultContext,
  store: VaultCredentials,
  account: string,
  hand: (secret: string) => Promise<Result> | Result,
): Promise<{ readonly result: Result } | null> {
  const row = await readEntryByAccount(context.log.writer.db, account);

  if (row === undefined) {
    return null;
  }

  const binding: BindingRef<'vault'> = await store.registerVault(
    { backend: 'vault', entryID: row.entry_id },
    {
      kind: 'static',
      label: `vault entry ${row.account}`,
      origins: parseOrigins(row.origins),
    },
  );

  return { result: await store.fill(binding, hand) };
}
