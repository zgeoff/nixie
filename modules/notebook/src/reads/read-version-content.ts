import type { ReadTx } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { noteContentSchema } from '../notes/notebook-notes.ts';
import type { NoteContent, NotebookScope } from '../types.ts';

// Opens the content of one version from its sealed event. Callers pass only versions of a note
// that is not forgotten, so an erased or damaged payload is a fault: it fails the call with the
// event named, and is never read as an empty note.
export async function readVersionContent(
  tx: ReadTx<NotebookScope>,
  eventID: string,
): Promise<NoteContent> {
  const opened = await tx.readPayload(eventID);

  return match(opened)
    .with({ kind: 'present' }, (present) => {
      const parsed = noteContentSchema.safeParse(present.payload['body']);

      if (!parsed.success) {
        throw new Error(`notebook event ${eventID} holds no note content: ${parsed.error.message}`);
      }

      return parsed.data;
    })
    .with({ kind: 'erased' }, () => {
      throw new Error(`notebook event ${eventID} is erased but its note is not forgotten`);
    })
    .with({ kind: 'damaged' }, (damaged) => {
      throw new Error(`notebook event ${eventID} is damaged: ${damaged.detail}`);
    })
    .exhaustive();
}
