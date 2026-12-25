import type { SubjectRef } from '@heynixie/kernel';
import { ENTRY_SUBJECT_TYPE, GROUP_SUBJECT_TYPE } from '../constants.ts';
import type { Entry } from '../types.ts';

// What an act on the entry uses, so that a rule can name the entry or its whole group.
export function buildEntryUses(entry: Pick<Entry, 'entryID' | 'groupID'>): readonly SubjectRef[] {
  return [
    { type: ENTRY_SUBJECT_TYPE, id: entry.entryID },
    { type: GROUP_SUBJECT_TYPE, id: entry.groupID },
  ];
}
