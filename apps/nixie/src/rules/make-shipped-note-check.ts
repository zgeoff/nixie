import type { Actors } from '../start/types.ts';
import { buildNixieStarterRules } from './build-nixie-starter-rules.ts';

// Makes the check of whether nixie shipped a rule's note: in a starter rule, or in a rule that a
// one-time import brings over.
export function makeShippedNoteCheck(
  actors: Actors,
  isImportedNote: (note: string) => boolean = () => false,
): (note: string) => boolean {
  const notes = new Set(buildNixieStarterRules(actors).map((rule) => rule.note));

  return (note) => notes.has(note) || isImportedNote(note);
}
