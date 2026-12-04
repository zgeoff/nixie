import type { BindingRef } from '@heynixie/credentials';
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

// Hands the entry's secret to `hand` under the credential store's checks. An update takes no lock,
// so the entry's version is read again after the secret: `hand` sees no secret of an entry that
// changed from `expectedVersion`, reads as `changed`, or of a locked one, reads as `locked`.
export async function fillEntry<Result>(
  context: VaultContext,
  store: VaultCredentials,
  request: EntryFillRequest,
  hand: (secret: string) => Promise<Result> | Result,
): Promise<EntryFillResult<Result>> {
  const row = await readEntryByAccount(context.log.writer.db, request.account);

  if (row === undefined) {
    return { kind: 'not_found' };
  }

  if (row.is_locked === 1) {
    return { kind: 'locked' };
  }

  const binding: BindingRef<'vault'> = await store.registerVault(
    { backend: 'vault', entryID: row.entry_id },
    {
      kind: 'static',
      label: `vault entry ${row.account}`,
      origins: parseOrigins(row.origins),
    },
  );

  return store.fill(binding, async (secret): Promise<EntryFillResult<Result>> => {
    const current = await readEntryByAccount(context.log.writer.db, request.account);

    if (current?.is_locked === 1) {
      return { kind: 'locked' };
    }

    if (current === undefined || current.version !== request.expectedVersion) {
      return { kind: 'changed' };
    }

    return { kind: 'filled', result: await hand(secret) };
  });
}
