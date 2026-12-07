import type { BindingRef, CredentialStore } from '@heynixie/credentials';
import { withWriteTransaction } from '@heynixie/log/records';
import type { OpenKeys } from '../lock/create-open-keys';
import type { KeyAnswer } from '../lock/open-entry-key';
import { openEntryKey } from '../lock/open-entry-key';
import { settleLegacyMove } from '../lock/settle-legacy-move';
import type { LegacyMoveRequest } from '../lock/write-legacy-move';
import { writeLegacyMove } from '../lock/write-legacy-move';
import { writeKeyReservation } from '../seal/write-key-reservation';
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
  | { readonly kind: 'prf_mismatch' }
  | { readonly kind: 'no_copy' }
  | { readonly kind: 'bad_prf' }
  | { readonly kind: 'key_mismatch' };

export interface EntryRevealRequest {
  readonly account: string;
  readonly device: string;

  // what the reveal of a locked entry brings to open its key; an entry that is not locked ignores it
  readonly keyAnswer?: KeyAnswer;
}

// Reveals an entry's secret to a device through the credential store, which checks the entry's
// removal counter under the lock that a forget takes. A forgotten entry reveals `[secret removed]`. A
// locked entry's key is opened with what the call brings and held open for this one read.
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

  // a refused key leaves the credential store as it was, so the entry is registered only past it
  const opening = row.is_locked === 0 ? null : await openEntryKey(context, row, request.keyAnswer);

  if (opening !== null && opening.kind !== 'opened') {
    return opening;
  }

  const binding: BindingRef<'vault'> = await store.registerVault(
    { backend: 'vault', entryID: row.entry_id },
    {
      kind: 'static',
      label: `vault entry ${row.account}`,
      origins: parseOrigins(row.origins),
    },
  );

  if (opening === null) {
    return {
      kind: 'revealed',
      password: await store.reveal(binding, request.device),
      entryKind,
    };
  }

  const password = await openKeys.hold(row.entry_id, opening.key, () =>
    store.reveal(binding, request.device),
  );

  // an entry locked for its own passkeys moves onto the lock key pair once one of them opened it
  if (row.entry_key_id === null && request.keyAnswer !== undefined) {
    await writeRevealMove(context, {
      entryID: row.entry_id,
      credentialID: request.keyAnswer.credentialID,
      key: opening.key,
    });
  }

  return { kind: 'revealed', password, entryKind };
}

// A reveal writes nothing else, so its move runs in a transaction of its own. A key that the last
// step fails to remove keeps its mark, and the next start removes it.
async function writeRevealMove(
  context: VaultContext,
  move: Omit<LegacyMoveRequest, 'entryKeyID'>,
): Promise<void> {
  const entryKeyID = await writeKeyReservation(context);

  let wrapperKeyIDs: readonly string[] | null;

  try {
    wrapperKeyIDs = await withWriteTransaction(context.log.writer, (tx) =>
      writeLegacyMove(tx, context, { ...move, entryKeyID }),
    );
  } catch (error) {
    await settleLegacyMove(context, entryKeyID, null).catch(() => null);

    throw error;
  }

  const moved = wrapperKeyIDs === null ? null : { entryID: move.entryID, wrapperKeyIDs };

  await settleLegacyMove(context, entryKeyID, moved).catch(() => null);
}
