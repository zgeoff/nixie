import type { WriteStoredResult } from '@heynixie/credentials';
import type { WriteGuard } from '@heynixie/log/records';
import { withWriteTransaction } from '@heynixie/log/records';
import type { ConnectionTables } from '../types';
import type { BackendContext } from './backend-context';
import { mintKey, removeKey } from './mint-key';
import { sealValue } from './seal-value';

interface StoredCredentialWrite {
  readonly name: string;
  readonly value: string;
  readonly fingerprint: string;
  readonly guard: WriteGuard | undefined;
}

// Seals the value under a key of its own and saves it under the name. A key stored before is
// replaced, and its old key goes once the new row commits, which also marks it for the sweep. A
// guard that refuses, in the same transaction, saves nothing and removes the key made for the value.
export async function writeStoredCredential(
  context: BackendContext,
  write: StoredCredentialWrite,
): Promise<WriteStoredResult> {
  const minted = await mintKey(context);

  const sealed = await sealValue(
    minted.key,
    { keyID: minted.keyID, table: 'stored_credentials', column: 'value_sealed' },
    write.value,
  );

  const outcome = await withWriteTransaction(context.log.writer, async (tx) => {
    if (write.guard !== undefined && !(await write.guard(tx))) {
      return 'refused';
    }

    const tables = tx.$extendTables<ConnectionTables>();

    const existing = await tables
      .selectFrom('stored_credentials')
      .select('key_id')
      .where('name', '=', write.name)
      .executeTakeFirst();

    if (existing === undefined) {
      await tables
        .insertInto('stored_credentials')
        .values({
          name: write.name,
          key_id: minted.keyID,
          value_sealed: sealed,
          fingerprint: write.fingerprint,
          updated_at: context.now(),
        })
        .execute();
    } else {
      await tables
        .updateTable('stored_credentials')
        .set({
          key_id: minted.keyID,
          value_sealed: sealed,
          fingerprint: write.fingerprint,
          updated_at: context.now(),
        })
        .where('name', '=', write.name)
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

    return { replacedKeyID: existing?.key_id ?? null };
  });

  if (outcome === 'refused') {
    await removeKey(context, minted.keyID);

    return 'refused';
  }

  context.heldKeys.delete(minted.keyID);

  if (outcome.replacedKeyID !== null) {
    await removeKey(context, outcome.replacedKeyID);
  }

  return 'saved';
}
