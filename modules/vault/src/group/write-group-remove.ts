import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultGroupRemovedCodec } from '../record/vault-group-removed-codec';
import { readGroupByName } from '../store/read-group-by-name';
import type { VaultContext, VaultTables } from '../types';
import type { GroupWriteRequest } from './types';

export type GroupRemoveResult =
  | { readonly kind: 'removed' }
  | { readonly kind: 'unknown_group' }
  | { readonly kind: 'not_empty' }
  | { readonly kind: 'is_default' }
  | { readonly kind: 'refused' };

// Removes a group that holds no entry, and that is not the default. A forgotten entry still sits in
// its group, so the group stays while any entry names it.
export function writeGroupRemove(
  context: VaultContext,
  request: GroupWriteRequest,
): Promise<GroupRemoveResult> {
  return withWriteTransaction(context.log.writer, async (tx): Promise<GroupRemoveResult> => {
    if (!(await request.guard(tx))) {
      return { kind: 'refused' };
    }

    const group = await readGroupByName(tx, request.name);

    if (group === undefined) {
      return { kind: 'unknown_group' };
    }

    if (group.is_default === 1) {
      return { kind: 'is_default' };
    }

    const entry = await tx
      .$extendTables<VaultTables>()
      .selectFrom('vault_entries')
      .select('entry_id')
      .where('group_id', '=', group.group_id)
      .executeTakeFirst();

    if (entry !== undefined) {
      return { kind: 'not_empty' };
    }

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: vaultGroupRemovedCodec.kind,
        definitions: context.definitions(),
        payload: vaultGroupRemovedCodec.encode({ groupID: group.group_id }),
      },
    ]);

    return { kind: 'removed' };
  });
}
