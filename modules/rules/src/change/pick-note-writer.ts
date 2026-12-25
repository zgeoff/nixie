import type { NoteWriter, RuleBody } from '../types.ts';

export interface NoteVersion {
  readonly actorID: string;

  // null for a version that can't be read
  readonly body: Pick<RuleBody, 'note'> | null;
}

// Who wrote the note of a rule's last version, from all its versions, oldest first. That is whoever
// made the version that last changed the note. A note that you put back stays nixie's when nixie
// wrote it first, or may have in a version that can't be read, so nixie's words never read as yours.
export function pickNoteWriter(versions: readonly NoteVersion[], you: string): NoteWriter {
  const note = versions.at(-1)?.body?.note;
  const before = versions.findLastIndex((version) => !hasNote(version, note));
  const changed = versions[before + 1];

  // the first version that has the note, or that nixie wrote and may have it
  const first = versions.find(
    (version) => hasNote(version, note) || (version.body === null && version.actorID !== you),
  );

  return changed?.actorID === you && first?.actorID === you ? 'you' : 'nixie';
}

function hasNote(version: NoteVersion, note: string | undefined): boolean {
  return version.body !== null && version.body.note === note;
}
