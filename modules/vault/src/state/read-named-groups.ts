import type { SubjectRef } from '@heynixie/kernel';
import { GROUP_SUBJECT_TYPE } from '../constants.ts';
import type { VaultReadTx } from '../types.ts';

export interface NamedGroup {
  readonly subject: SubjectRef;
  readonly name: string;
}

// A card names only groups its action uses. A list of rules asks for all groups with null.
export async function readNamedGroups(
  tx: Pick<VaultReadTx, 'db'>,
  subjects: readonly SubjectRef[] | null,
): Promise<readonly NamedGroup[]> {
  const ids = subjects?.filter((one) => one.type === GROUP_SUBJECT_TYPE).map((one) => one.id);

  if (ids?.length === 0) {
    return [];
  }

  const query = tx.db.selectFrom('vault_groups').select(['group_id', 'name']);

  const groups = await (ids === undefined ? query : query.where('group_id', 'in', ids)).execute();

  return groups.map((group) => ({
    subject: { type: GROUP_SUBJECT_TYPE, id: group.group_id },
    name: group.name,
  }));
}
