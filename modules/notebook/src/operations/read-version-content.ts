import type { WriteTx } from '@heynixie/core';
import { match } from 'ts-pattern';
import { parseNotebookEvent } from '../state/parse-notebook-event.ts';
import type { NoteContent } from '../types.ts';

// Opens the content of one version from its sealed event. Callers pass only versions of a note
// that is not forgotten, so an erased or damaged payload is a fault: it fails the call with the
// event named, and is never read as an empty note.
export function readVersionContent(tx: WriteTx, eventID: string, version: number): NoteContent {
  const opened = tx.readPayload(eventID);

  return match(opened)
    .with({ kind: 'present' }, (present) => {
      const kind = version === 1 ? 'notebook.written' : 'notebook.edited';
      const parsed = parseNotebookEvent(kind, present.payload);

      if (parsed.kind === 'invalid') {
        throw new Error(`notebook event ${eventID} holds no note content: ${parsed.issue}`);
      }

      return match(parsed.input)
        .with({ kind: 'notebook.written' }, { kind: 'notebook.edited' }, (event) => ({
          title: event.payload.title,
          body: event.payload.body,
          tags: event.payload.tags,
          isPrivate: event.payload.isPrivate,
        }))
        .otherwise(() => {
          throw new Error(`notebook event ${eventID} is not a written or edited note`);
        });
    })
    .with({ kind: 'erased' }, () => {
      throw new Error(`notebook event ${eventID} is erased but its note is not forgotten`);
    })
    .with({ kind: 'damaged' }, (damaged) => {
      throw new Error(`notebook event ${eventID} is damaged: ${damaged.detail}`);
    })
    .exhaustive();
}
