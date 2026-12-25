import type { SubjectRef } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';

interface ShownLink {
  readonly isPrivate: boolean;

  // what it points at, once that is gone
  readonly gone: SubjectRef | null;
}

// Whether a link that a result shows may hold words about a private note. A forgotten note may have
// been one.
export function hasPrivateWords(link: ShownLink): boolean {
  return link.isPrivate || link.gone?.type === NOTE_SUBJECT_TYPE;
}
