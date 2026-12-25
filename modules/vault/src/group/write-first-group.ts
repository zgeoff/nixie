import { FIRST_GROUP_NAME, GROUP_KINDS, GROUP_SUBJECT_TYPE } from '../constants.ts';
import { readGroups } from '../state/read-groups.ts';
import type { Group, VaultWriteTx } from '../types.ts';

// The group that takes an entry that names none. A new vault gets its first one here.
export async function writeFirstGroup(tx: VaultWriteTx): Promise<Group> {
  const groups = await readGroups(tx);

  const found = groups.find((group) => group.isDefault);

  if (found !== undefined) {
    return found;
  }

  const isWhole = await tx.readIsWhole(['groups']);

  // a default that seems gone may come back at the next start
  if (!isWhole) {
    throw new Error(
      'nixie can’t read one of its records of the groups, so it can’t tell which one is the default',
    );
  }

  // no two groups share a name, so one that you gave this name becomes the default
  const named = groups.find((group) => group.name === FIRST_GROUP_NAME);
  const groupID = named?.groupID ?? tx.newSubject(GROUP_SUBJECT_TYPE).id;
  const subject = { type: GROUP_SUBJECT_TYPE, id: groupID } as const;
  const payload = { name: FIRST_GROUP_NAME };

  if (named === undefined) {
    await tx.append({ kind: GROUP_KINDS.added, subject, copies: [], payload });
  }

  await tx.append({ kind: GROUP_KINDS.defaultSet, subject, copies: [], payload });

  return { groupID, name: FIRST_GROUP_NAME, isDefault: true };
}
