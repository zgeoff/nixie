import invariant from 'tiny-invariant';
import type { VaultReadTx } from '../types.ts';
import { readGroups } from './read-groups.ts';

// The name of the group that an entry is in, which stays for as long as it holds an entry.
export async function readGroupName(tx: Pick<VaultReadTx, 'db'>, groupID: string): Promise<string> {
  const groups = await readGroups(tx);

  const group = groups.find((one) => one.groupID === groupID);

  invariant(group !== undefined, 'a group that holds an entry is there');

  return group.name;
}
