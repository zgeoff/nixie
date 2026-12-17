import type { NoteRow } from '../types.ts';

// The notebook is the assistant's, so the assistant sees every note. Any other actor, the owner
// included, sees only notes that are not private and not forgotten: a forgotten note keeps no
// record of whether it was private. Every read, link and change goes through this one check.
export function isNoteVisible(role: string, note: Pick<NoteRow, 'state' | 'is_private'>): boolean {
  if (role === 'assistant') {
    return true;
  }

  return note.state !== 'forgotten' && note.is_private === 0;
}
