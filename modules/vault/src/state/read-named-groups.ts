import type { SubjectRef } from '@heynixie/kernel';
import { GROUP_SUBJECT_TYPE } from '../constants.ts';
import type { VaultReadTx } from '../types.ts';
import { readGroups } from './read-groups.ts';

export interface NamedGroup {
  readonly subject: SubjectRef;
  readonly name: string;
}

// Every group with its name, for whoever would show a group by its ID.
export async function readNamedGroups(tx: Pick<VaultReadTx, 'db'>): Promise<readonly NamedGroup[]> {
  const groups = await readGroups(tx);

  return groups.map((group) => ({
    subject: { type: GROUP_SUBJECT_TYPE, id: group.groupID },
    name: group.name,
  }));
}
