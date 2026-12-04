import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import { vaultEntryAddedCodec } from '../record/vault-entry-added-codec';
import { removeKeyMarks } from '../seal/remove-key-marks';
import { writeSealedValue } from '../seal/write-sealed-value';
import { readDefaultGroup } from '../store/read-default-group';
import type { VaultContext } from '../types';

// Seeds a card entry through the vault's own record, because the wallet that adds one is not built
// yet. Returns its account.
export async function seedCardEntry(context: VaultContext): Promise<string> {
  const labelKeyID = await writeSealedValue(context, 'label', 'travel card');
  const secretKeyID = await writeSealedValue(context, 'secret', '4111111111111111');

  const account = context.createShortID();

  await withWriteTransaction(context.log.writer, async (tx) => {
    const group = await readDefaultGroup(tx);

    if (group === undefined) {
      throw new Error('the vault has no default group');
    }

    await writeRecordsInTransaction(tx, context.log, [
      {
        kind: vaultEntryAddedCodec.kind,
        definitions: context.definitions(),
        payload: vaultEntryAddedCodec.encode({
          entryID: crypto.randomUUID(),
          account,
          kind: 'card',
          groupID: group.group_id,
          isAssistantOwned: false,
          origins: [],
          username: null,
          labelKeyID,
          secretKeyID,
        }),
      },
    ]);

    await removeKeyMarks(tx, [labelKeyID, secretKeyID]);
  });

  return account;
}
