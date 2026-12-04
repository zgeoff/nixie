import { createShortID } from '@heynixie/db/database';
import type { WriteGuard } from '@heynixie/log/records';
import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultEntryAddedCodec } from '../record/vault-entry-added-codec';
import { readDefaultGroup } from '../store/read-default-group';
import { readGroupByName } from '../store/read-group-by-name';
import type { VaultContext, VaultTables } from '../types';
import { mintSealedValue, removeMintedKeys } from './mint-sealed-value';

export interface EntryAddRequest {
  readonly label: string;
  readonly origins: readonly string[];
  readonly username: string | null;
  readonly password: string;
  readonly group: string | undefined;
  readonly isAssistantOwned: boolean;
  readonly guard: WriteGuard;
}

export type EntryAddResult =
  | { readonly kind: 'added'; readonly account: string }
  | { readonly kind: 'unknown_group' }
  | { readonly kind: 'refused' };

// Adds a password entry. The label and the password are sealed under keys of their own, which the
// record names, so no record, row or log line holds either. A write that does not commit removes
// the keys it made.
export async function writeEntryAdd(
  context: VaultContext,
  request: EntryAddRequest,
): Promise<EntryAddResult> {
  const reader = context.log.writer.db;

  const known =
    request.group === undefined
      ? await readDefaultGroup(reader)
      : await readGroupByName(reader, request.group);

  if (known === undefined) {
    return { kind: 'unknown_group' };
  }

  const label = await mintSealedValue(context, 'label', request.label);
  const secret = await mintSealedValue(context, 'secret', request.password);

  const entryID = crypto.randomUUID();
  const account = createShortID();

  const result = await withWriteTransaction(
    context.log.writer,
    async (tx): Promise<EntryAddResult> => {
      if (!(await request.guard(tx))) {
        return { kind: 'refused' };
      }

      const group =
        request.group === undefined
          ? await readDefaultGroup(tx)
          : await readGroupByName(tx, request.group);

      if (group === undefined) {
        return { kind: 'unknown_group' };
      }

      const tables = tx.$extendTables<VaultTables>();

      await tables
        .insertInto('vault_sealed')
        .values([
          { key_id: label.keyID, sealed: label.sealed },
          { key_id: secret.keyID, sealed: secret.sealed },
        ])
        .execute();

      await writeRecordsInTransaction(tx, context.log, [
        {
          kind: vaultEntryAddedCodec.kind,
          definitions: context.definitions(),
          payload: vaultEntryAddedCodec.encode({
            entryID,
            account,
            kind: 'password',
            groupID: group.group_id,
            isAssistantOwned: request.isAssistantOwned,
            origins: [...request.origins],
            username: request.username,
            labelKeyID: label.keyID,
            secretKeyID: secret.keyID,
          }),
        },
      ]);

      return { kind: 'added', account };
    },
  );

  if (result.kind !== 'added') {
    await removeMintedKeys(context, [label.keyID, secret.keyID]);
  }

  return result;
}
