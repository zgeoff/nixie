import type { BindingRef, CredentialStore } from '@heynixie/credentials';
import { z } from 'zod';
import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext } from '../types';

export type VaultCredentials = Pick<CredentialStore, 'registerVault' | 'reveal'>;

export type EntryRevealResult =
  | { readonly kind: 'revealed'; readonly password: string }
  | { readonly kind: 'not_found' };

export interface EntryRevealRequest {
  readonly account: string;
  readonly device: string;
}

const originsSchema = z.array(z.string());

// Reveals an entry's secret to a device through the credential store, which checks the entry's
// removal counter under the lock that a forget takes. A forgotten entry reveals `[secret removed]`.
export async function revealEntry(
  context: VaultContext,
  store: VaultCredentials,
  request: EntryRevealRequest,
): Promise<EntryRevealResult> {
  const row = await readEntryByAccount(context.log.writer.db, request.account);

  if (row === undefined) {
    return { kind: 'not_found' };
  }

  const binding: BindingRef<'vault'> = await store.registerVault(
    { backend: 'vault', entryID: row.entry_id },
    {
      kind: 'static',
      label: `vault entry ${row.account}`,
      origins: originsSchema.parse(JSON.parse(row.origins)),
    },
  );

  return { kind: 'revealed', password: await store.reveal(binding, request.device) };
}
