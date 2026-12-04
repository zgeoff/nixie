import type { Projection } from '@heynixie/log/records';
import { vaultGroupAddedCodec } from '../record/vault-group-added-codec';
import { vaultGroupDefaultSetCodec } from '../record/vault-group-default-set-codec';
import { vaultGroupRemovedCodec } from '../record/vault-group-removed-codec';
import type { VaultTables } from '../types';

// One row per live group. The default group is the one whose flag is set.
export const vaultGroupsProjection: Projection = {
  table: 'vault_groups',
  keyColumn: 'group_id',
  fold: async (tx, record) => {
    const tables = tx.$extendTables<VaultTables>();

    if (record.kind === vaultGroupAddedCodec.kind) {
      const added = vaultGroupAddedCodec.decode(record.payload);

      await tables
        .insertInto('vault_groups')
        .values({
          group_id: added.groupID,
          short_id: added.shortID,
          name: added.name,
          is_default: 0,
          updated_sequence: record.sequence,
        })
        .onConflict((conflict) => conflict.doNothing())
        .execute();

      return [added.groupID];
    }

    if (record.kind === vaultGroupRemovedCodec.kind) {
      const removed = vaultGroupRemovedCodec.decode(record.payload);

      await tables.deleteFrom('vault_groups').where('group_id', '=', removed.groupID).execute();

      return [removed.groupID];
    }

    if (record.kind === vaultGroupDefaultSetCodec.kind) {
      const set = vaultGroupDefaultSetCodec.decode(record.payload);

      const before = await tables
        .selectFrom('vault_groups')
        .select('group_id')
        .where('is_default', '=', 1)
        .execute();

      await tables.updateTable('vault_groups').set({ is_default: 0 }).execute();

      await tables
        .updateTable('vault_groups')
        .set({ is_default: 1, updated_sequence: record.sequence })
        .where('group_id', '=', set.groupID)
        .execute();

      return [...before.map((row) => row.group_id), set.groupID];
    }

    return [];
  },
};
