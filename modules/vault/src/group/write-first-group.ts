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

  const subject = tx.newSubject(GROUP_SUBJECT_TYPE);
  const payload = { name: FIRST_GROUP_NAME };

  await tx.append({ kind: GROUP_KINDS.added, subject, copies: [], payload });
  await tx.append({ kind: GROUP_KINDS.defaultSet, subject, copies: [], payload });

  return { groupID: subject.id, name: FIRST_GROUP_NAME, isDefault: true };
}
