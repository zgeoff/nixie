import type { ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { parseNoteContent } from '../state/parse-note-content.ts';
import type { NoteContent, NotebookScope, VersionEvent } from '../types.ts';

// Opens the content of one version from its sealed event. Callers pass only versions of a note
// that is not forgotten, so an erased or damaged payload is a fault: it fails the call with the
// event named, and is never read as an empty note.
export async function readVersionContent(
  tx: ReadTx<NotebookScope>,
  event: VersionEvent,
): Promise<NoteContent> {
  const eventID = event.eventID;

  const opened = await tx.readPayload(eventID);

  return match(opened)
    .with({ kind: 'present' }, (present) => parseNoteContent(event.kind, present.payload))
    .with({ kind: 'erased' }, () => {
      throw new Error(`notebook event ${eventID} is erased but its note is not forgotten`);
    })
    .with({ kind: 'damaged' }, (damaged) => {
      throw new Error(`notebook event ${eventID} is damaged: ${damaged.detail}`);
    })
    .exhaustive();
}
