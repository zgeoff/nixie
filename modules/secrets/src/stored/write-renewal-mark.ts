import { toTableReader } from '../tables/to-table-reader.ts';
import type { SecretRow, SecretsScope, SecretsWriteTx, TableShape } from './types.ts';
import type { SecretContext } from './write-secret-version.ts';

export interface RenewalMark {
  readonly ref: string;

  // the version the renewal sends, so a mark never lands on one that replaced it
  readonly base: number;
  readonly isUnsure: boolean;
}

// Records that a renewal was sent, or that its answer settled it. Returns whether it applied.
export async function writeRenewalMark<
  Owner extends string,
  Type extends string,
  Tables extends TableShape<Tables>,
>(
  tx: SecretsWriteTx<SecretsScope<Owner, Type, Tables>>,
  context: SecretContext<Owner, Type>,
  mark: RenewalMark,
): Promise<boolean> {
  const row = await toTableReader<SecretRow>(tx.db)
    .selectFrom(context.names.current)
    .select(['version', 'subject_id'])
    .where('ref', '=', mark.ref)
    .executeTakeFirst();

  if (row?.version !== mark.base) {
    return false;
  }

  await tx.append({
    kind: context.renewalKind,
    subject: { type: context.subjectType, id: row.subject_id },
    clear: { renewal: { ref: mark.ref, version: mark.base, isUnsure: mark.isUnsure } },
    payload: {},
  });

  return true;
}
