import type { SubjectRef } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import type { LinkType, LinksTable } from '../types.ts';

export interface Neighbor {
  readonly link: LinksTable;
  readonly subject: SubjectRef;
}

// The records one link away, both ways: what a note links to, and the notes that link to any record.
export function collectNeighbors(
  links: readonly LinksTable[],
  from: SubjectRef,
  types: readonly LinkType[] | undefined,
): readonly Neighbor[] {
  const followed = links.filter((link) => types === undefined || types.includes(link.type));

  const outgoing = followed
    .filter((link) => from.type === NOTE_SUBJECT_TYPE && link.from_id === from.id)
    .map((link) => ({ link, subject: { type: link.to_type, id: link.to_id } }));

  const incoming = followed
    .filter((link) => link.to_type === from.type && link.to_id === from.id)
    .map((link) => ({ link, subject: { type: NOTE_SUBJECT_TYPE, id: link.from_id } }));

  return [...outgoing, ...incoming];
}
