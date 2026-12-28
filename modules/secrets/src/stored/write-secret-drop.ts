import { readCurrentRow } from './read-secret-value.ts';
import type { SecretsScope, SecretsWriteTx, TableShape } from './types.ts';
import { writeSealedVersion } from './write-secret-version.ts';
import type { SecretContext } from './write-secret-version.ts';

// Erases a kept secret at once, value, name and all, but leaves a damaged record in the log. The
// audit keeps a line that it was withdrawn. Returns false for one that is gone already.
export async function writeSecretDrop<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(
  tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
  context: SecretContext<Owner, Type>,
  ref: string,
): Promise<boolean> {
  const row = await readCurrentRow(tx, context.names, ref);

  if (row === undefined || row.change === 'withdrawn') {
    return false;
  }

  await writeSealedVersion(
    tx,
    context,
    { sealed: null, label: null, shortID: null },
    { ref, version: row.version + 1, change: 'withdrawn' },
  );

  await tx.dropWords({ type: context.subjectType, id: row.subject_id });

  const last = await readCurrentRow(tx, context.names, ref);

  // The empty version goes too, so nothing waits to be erased.
  if (last !== undefined) {
    await tx.dropWords({ type: context.subjectType, id: last.subject_id });
  }

  return true;
}
