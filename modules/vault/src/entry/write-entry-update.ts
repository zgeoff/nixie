import type { WriteGuard } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultGroupChangedCodec } from '../record/vault-group-changed-codec';
import { vaultSecretChangedCodec } from '../record/vault-secret-changed-codec';
import { readEntryByAccount } from '../store/read-entry-by-account';
import { readGroupByName } from '../store/read-group-by-name';
import type { VaultContext, VaultTables } from '../types';
import type { MintedValue } from './mint-sealed-value';
import { mintSealedValue, removeMintedKeys } from './mint-sealed-value';

export interface EntryUpdateRequest {
  readonly account: string;
  readonly group: string | undefined;
  readonly password: string | undefined;
  readonly guard: WriteGuard;
}

export type EntryUpdateResult =
  | { readonly kind: 'updated' }
  | { readonly kind: 'not_found' }
  | { readonly kind: 'forgotten' }
  | { readonly kind: 'unknown_group' }
  | { readonly kind: 'refused' };

// Changes an entry's group, its secret or both. The version rises with each change, so an approval
// that named the old version no longer matches. A new secret gets a new key, and the old key goes
// once the change commits.
export async function writeEntryUpdate(
  context: VaultContext,
  request: EntryUpdateRequest,
): Promise<EntryUpdateResult> {
  const secret: MintedValue | null =
    request.password === undefined
      ? null
      : await mintSealedValue(context, 'secret', request.password);

  const outcome = await withWriteTransaction(
    context.log.writer,
    async (
      tx,
    ): Promise<EntryUpdateResult | { readonly kind: 'done'; readonly oldKeyID: string }> => {
      if (!(await request.guard(tx))) {
        return { kind: 'refused' };
      }

      const entry = await readEntryByAccount(tx, request.account);

      if (entry === undefined) {
        return { kind: 'not_found' };
      }

      if (entry.state === 'forgotten') {
        return { kind: 'forgotten' };
      }

      const group =
        request.group === undefined ? undefined : await readGroupByName(tx, request.group);

      if (request.group !== undefined && group === undefined) {
        return { kind: 'unknown_group' };
      }

      const definitions = context.definitions();
      const inputs = [];
      let version = entry.version;

      if (group !== undefined && group.group_id !== entry.group_id) {
        version += 1;

        inputs.push({
          kind: vaultGroupChangedCodec.kind,
          definitions,
          payload: vaultGroupChangedCodec.encode({
            entryID: entry.entry_id,
            groupID: group.group_id,
            version,
          }),
        });
      }

      if (secret !== null) {
        version += 1;

        const tables = tx.$extendTables<VaultTables>();

        await tables
          .insertInto('vault_sealed')
          .values({ key_id: secret.keyID, sealed: secret.sealed })
          .execute();

        await tables.deleteFrom('vault_sealed').where('key_id', '=', entry.secret_key_id).execute();

        inputs.push({
          kind: vaultSecretChangedCodec.kind,
          definitions,
          payload: vaultSecretChangedCodec.encode({
            entryID: entry.entry_id,
            secretKeyID: secret.keyID,
            version,
          }),
        });
      }

      if (inputs.length > 0) {
        await writeRecordsInTransaction(tx, context.log, inputs);
      }

      return { kind: 'done', oldKeyID: entry.secret_key_id };
    },
  );

  if (outcome.kind !== 'done') {
    if (secret !== null) {
      await removeMintedKeys(context, [secret.keyID]);
    }

    return outcome;
  }

  if (secret !== null) {
    await removeMintedKeys(context, [outcome.oldKeyID]);
  }

  return { kind: 'updated' };
}
