import type { NoteWriter, RuleBody } from '../types.ts';

export interface NoteVersion {
  // who wrote the note, if this version brought it in
  readonly writer: NoteWriter;

  // null for a version that can't be read
  readonly body: Pick<RuleBody, 'note'> | null;
}

// Who wrote the note of a rule's last version, from all its versions, oldest first. It is nixie's
// once any version of nixie's brought it in, or may have in a body that can't be read, so nixie's
// words never read as yours when you put them back.
export function pickNoteWriter(versions: readonly NoteVersion[]): NoteWriter {
  const note = versions.at(-1)?.body?.note;

  const isNixies = versions.some((version, index) => {
    const before = versions[index - 1];
    const mayHaveNote = version.body === null || version.body.note === note;
    const wasThere = before !== undefined && before.body !== null && before.body.note === note;

    return version.writer === 'nixie' && mayHaveNote && !wasThere;
  });

  return isNixies ? 'nixie' : 'you';
}
