import type { BindingRef } from '@heynixie/credentials';
import type { OpenKeys } from '../lock/create-open-keys';
import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext } from '../types';
import { parseOrigins } from './parse-origins';
import type { VaultCredentials } from './reveal-entry';

export interface EntryFillRequest {
  readonly account: string;
  readonly expectedVersion: number;
}

export type EntryFillResult<Result> =
  | { readonly kind: 'filled'; readonly result: Result }
  | { readonly kind: 'changed' }
  | { readonly kind: 'locked' }
  | { readonly kind: 'not_found' };

// Hands the entry's secret to `hand` under the credential store's checks. The entry's version is read
// again after the secret, so `hand` sees no secret of an entry that changed from `expectedVersion`.
// A locked entry hands its secret only inside a call that holds the entry's key open.
export interface FillStores {
  readonly store: VaultCredentials;
  readonly openKeys: OpenKeys;
}

export async function fillEntry<Result>(
  context: VaultContext,
  stores: FillStores,
  request: EntryFillRequest,
  hand: (secret: string) => Promise<Result> | Result,
): Promise<EntryFillResult<Result>> {
  const row = await readEntryByAccount(context.log.writer.db, request.account);

  if (row === undefined) {
    return { kind: 'not_found' };
  }

  if (row.is_locked === 1 && stores.openKeys.readKey(row.entry_id) === null) {
    return { kind: 'locked' };
  }

  const binding: BindingRef<'vault'> = await stores.store.registerVault(
    { backend: 'vault', entryID: row.entry_id },
    {
      kind: 'static',
      label: `vault entry ${row.account}`,
      origins: parseOrigins(row.origins),
    },
  );

  return stores.store.fill(binding, async (secret): Promise<EntryFillResult<Result>> => {
    const current = await readEntryByAccount(context.log.writer.db, request.account);

    if (current?.is_locked === 1 && stores.openKeys.readKey(current.entry_id) === null) {
      return { kind: 'locked' };
    }

    if (current === undefined || current.version !== request.expectedVersion) {
      return { kind: 'changed' };
    }

    return { kind: 'filled', result: await hand(secret) };
  });
}
