import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultGroupAddedCodec } from '../record/vault-group-added-codec';
import { vaultGroupDefaultSetCodec } from '../record/vault-group-default-set-codec';
import type { VaultContext, VaultTables } from '../types';

// A deployment starts with one group, the config's default group, as its default. The group comes
// from records, so a rebuild of the projection keeps it. A deployment that holds a group already
// changes nothing, whatever the config now says.
export function writeDefaultGroup(context: VaultContext): Promise<void> {
  return withWriteTransaction(context.log.writer, async (tx) => {
    const existing = await tx
      .$extendTables<VaultTables>()
      .selectFrom('vault_groups')
      .select('group_id')
      .executeTakeFirst();

    if (existing !== undefined) {
      return;
    }

    const groupID = crypto.randomUUID();
    const shortID = context.createShortID();
    const definitions = context.definitions();

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: vaultGroupAddedCodec.kind,
        definitions,
        payload: vaultGroupAddedCodec.encode({
          groupID,
          shortID,
          name: context.settings.defaultGroup,
        }),
      },
      {
        kind: vaultGroupDefaultSetCodec.kind,
        definitions,
        payload: vaultGroupDefaultSetCodec.encode({ groupID }),
      },
    ]);
  });
}
