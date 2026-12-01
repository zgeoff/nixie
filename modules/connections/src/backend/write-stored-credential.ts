import { withWriteTransaction } from '@heynixie/log/records';
import type { ConnectionTables } from '../types';
import type { BackendContext } from './backend-context';
import { mintKey, removeKey } from './mint-key';
import { sealValue } from './seal-value';

// Seals the value under a key of its own and saves it under the name. A key stored before is
// replaced, and its old key goes once the new row commits. The commit also marks the old key, so a
// crash before the delete leaves a mark for the sweep.
export async function writeStoredCredential(
  context: BackendContext,
  name: string,
  value: string,
  fingerprint: string,
): Promise<void> {
  const minted = await mintKey(context);

  const sealed = await sealValue(
    minted.key,
    { keyID: minted.keyID, table: 'stored_credentials', column: 'value_sealed' },
    value,
  );

  const replacedKeyID = await withWriteTransaction(context.log.writer, async (tx) => {
    const tables = tx.$extendTables<ConnectionTables>();

    const existing = await tables
      .selectFrom('stored_credentials')
      .select('key_id')
      .where('name', '=', name)
      .executeTakeFirst();

    if (existing === undefined) {
      await tables
        .insertInto('stored_credentials')
        .values({
          name,
          key_id: minted.keyID,
          value_sealed: sealed,
          fingerprint,
          updated_at: context.now(),
        })
        .execute();
    } else {
      await tables
        .updateTable('stored_credentials')
        .set({
          key_id: minted.keyID,
          value_sealed: sealed,
          fingerprint,
          updated_at: context.now(),
        })
        .where('name', '=', name)
        .execute();
    }

    await tables.deleteFrom('key_marks').where('key_id', '=', minted.keyID).execute();

    if (existing !== undefined) {
      await tables
        .insertInto('key_marks')
        .values({ key_id: existing.key_id, marked_at: context.now() })
        .onConflict((conflict) => conflict.doNothing())
        .execute();
    }

    return existing?.key_id ?? null;
  });

  context.heldKeys.delete(minted.keyID);

  if (replacedKeyID !== null) {
    await removeKey(context, replacedKeyID);
  }
}
