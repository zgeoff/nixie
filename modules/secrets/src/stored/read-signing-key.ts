import { findSecretPayload } from './find-secret-payload.ts';
import { readCurrentRow } from './read-secret-value.ts';
import type { SecretReader, StoredAs, TableShape } from './types.ts';

// The private half of a kept key pair, or null for any other secret and one that is gone.
export async function readSigningKey<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(tx: SecretReader<Owner, Type, Tables>, storedAs: StoredAs, ref: string): Promise<string | null> {
  const row = await readCurrentRow(tx, storedAs.names, ref);

  if (row === undefined) {
    return null;
  }

  const opened = await tx.readPayload(row.event_id);

  return findSecretPayload(storedAs.kind, opened)?.signingKey ?? null;
}
