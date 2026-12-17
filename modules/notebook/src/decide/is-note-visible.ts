import type { NoteRow } from '../types.ts';

// The notebook is the assistant's, so the assistant sees every note. Any other actor, the owner
// included, sees only notes that are not private and not forgotten: a forgotten note keeps no
// record of whether it was private. Every read, link and change goes through this one check.
export function isNoteVisible(
  isAssistant: boolean,
  note: Pick<NoteRow, 'state' | 'isPrivate'>,
): boolean {
  if (isAssistant) {
    return true;
  }

  return note.state !== 'forgotten' && !note.isPrivate;
}
