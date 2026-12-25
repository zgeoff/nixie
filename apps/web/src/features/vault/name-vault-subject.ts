import type { ReadAct, SubjectRef } from '../../system/modules/types.ts';
import { ENTRY_SUBJECT_TYPE } from './constants.ts';

// An entry or a group that a question or an activity row names. null once it is gone.
export async function nameVaultSubject(subject: SubjectRef, read: ReadAct): Promise<string | null> {
  const vault = await read('vault.read-entries', {});

  if (subject.type === ENTRY_SUBJECT_TYPE) {
    const label = vault.entries.find((entry) => entry.entryID === subject.id)?.label ?? null;

    return label === null ? null : `the vault entry “${label}”`;
  }

  const group = vault.groups.find((one) => one.groupID === subject.id);

  return group === undefined ? null : `the vault group “${group.name}”`;
}
