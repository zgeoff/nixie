import type { NoteWriter, RuleBody } from '../types.ts';

export interface NoteVersion {
  readonly actorID: string;

  // null for a version that can't be read
  readonly body: Pick<RuleBody, 'note'> | null;
}

// Who wrote the note of a rule's last version, from all its versions, oldest first. That is whoever
// made the version that last changed the note. A note that you put back stays nixie's when nixie
// wrote it before, or may have in a version that can't be read, so nixie's words never read as yours.
export function pickNoteWriter(versions: readonly NoteVersion[], you: string): NoteWriter {
  const note = versions.at(-1)?.body?.note;
  const before = versions.findLastIndex((version) => !hasNote(version, note));
  const changed = versions[before + 1];

  const isNixies = versions
    .slice(0, before + 1)
    .some(
      (version) => version.actorID !== you && (version.body === null || hasNote(version, note)),
    );

  return changed?.actorID === you && !isNixies ? 'you' : 'nixie';
}

function hasNote(version: NoteVersion, note: string | undefined): boolean {
  return version.body !== null && version.body.note === note;
}
