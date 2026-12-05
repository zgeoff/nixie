import type { BindingRef, CredentialStore } from '@heynixie/credentials';
import type { OpenKeys } from '../lock/create-open-keys';
import type { PRFAnswer } from '../lock/open-secret-key';
import { openSecretKey } from '../lock/open-secret-key';
import { readEntryByAccount } from '../store/read-entry-by-account';
import type { VaultContext } from '../types';
import { parseOrigins } from './parse-origins';

export type VaultCredentials = Pick<CredentialStore, 'registerVault' | 'reveal' | 'fill'>;

export type EntryRevealResult =
  | {
      readonly kind: 'revealed';

      // the sealed text: a password, or for a card the JSON of its number, expiry and code
      readonly password: string;
      readonly entryKind: 'password' | 'card';
    }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'no_prf' }
  | { readonly kind: 'no_copy' }
  | { readonly kind: 'bad_prf' };

export interface EntryRevealRequest {
  readonly account: string;
  readonly device: string;

  // the PRF answer of a locked entry's reveal; an entry that is not locked ignores it
  readonly prf?: PRFAnswer;
}

// Reveals an entry's secret to a device through the credential store, which checks the entry's
// removal counter under the lock that a forget takes. A forgotten entry reveals `[secret removed]`. A
// locked entry's secret key is unwrapped with the PRF answer and held open for this one read.
export async function revealEntry(
  context: VaultContext,
  store: VaultCredentials,
  openKeys: OpenKeys,
  request: EntryRevealRequest,
): Promise<EntryRevealResult> {
  const row = await readEntryByAccount(context.log.writer.db, request.account);

  if (row === undefined) {
    return { kind: 'not_found' };
  }

  const entryKind = row.kind === 'card' ? 'card' : 'password';

  const binding: BindingRef<'vault'> = await store.registerVault(
    { backend: 'vault', entryID: row.entry_id },
    {
      kind: 'static',
      label: `vault entry ${row.account}`,
      origins: parseOrigins(row.origins),
    },
  );

  if (row.is_locked === 0) {
    return {
      kind: 'revealed',
      password: await store.reveal(binding, request.device),
      entryKind,
    };
  }

  if (request.prf === undefined) {
    return { kind: 'no_prf' };
  }

  const opening = await openSecretKey(context, row.entry_id, request.prf);

  if (opening.kind !== 'opened') {
    return opening;
  }

  const password = await openKeys.hold(row.entry_id, opening.key, () =>
    store.reveal(binding, request.device),
  );

  return { kind: 'revealed', password, entryKind };
}
