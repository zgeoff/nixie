import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { LINK_TYPES, NOTE_SUBJECT_TYPE, READS_NOTES } from '../../constants.ts';
import { listLinkingInput } from '../../inputs/list-linking-input.ts';
import type { ListLinkingInput } from '../../inputs/list-linking-input.ts';
import { noteIDSchema, toNoteID } from '../../notes/to-note-id.ts';
import { readLinksAt } from '../../reads/read-links.ts';
import { readNoteContents } from '../../reads/read-note-contents.ts';
import { readNoteRows } from '../../reads/read-note-row.ts';
import type { NotebookScope } from '../../types.ts';

const linkingNote = z.strictObject({
  kind: z.literal('note'),
  noteID: noteIDSchema,
  title: z.string(),
  types: z.array(z.enum(LINK_TYPES)),
});

// A private note says only that it links, with no ID to follow.
const linkingPrivate = z.strictObject({ kind: z.literal('private') });
const linking = z.discriminatedUnion('kind', [linkingNote, linkingPrivate]);
const listLinkingOutput = z.strictObject({ notes: z.array(linking) });

// For the user's own question before a forget, so what they forget doesn't surprise them.
export function buildListLinking(): Operation<
  NotebookScope,
  ListLinkingInput,
  z.infer<typeof listLinkingOutput>
> {
  return {
    description: 'Lists the notes that link to a record.',
    input: listLinkingInput,
    content: [],
    output: listLinkingOutput,
    impact: () => READS_NOTES,
    describe: () => ({ sentence: 'List the notes that link to a record', fields: [] }),
    apply: async (tx, input) => {
      const rows = await readNoteRows(tx);

      // Even a count would say that something links to the private note.
      if (
        input.subject.type === NOTE_SUBJECT_TYPE &&
        rows.get(input.subject.id)?.isPrivate === true
      ) {
        return done({ notes: [] });
      }

      const links = await readLinksAt(tx, input.subject);

      const notes = [...new Set(links.map((link) => link.from_id))].flatMap((id) => {
        const row = rows.get(id);

        return row === undefined ? [] : [row];
      });

      const contents = await readNoteContents(
        tx,
        notes.filter((row) => !row.isPrivate).map((row) => row.noteID),
      );

      return done({
        notes: notes.flatMap((row): z.infer<typeof linking>[] => {
          if (row.isPrivate) {
            return [{ kind: 'private' }];
          }

          const content = contents.get(row.noteID) ?? null;

          if (content === null) {
            return [];
          }

          const own = links.filter((link) => link.from_id === row.noteID);

          const types = new Set(own.map((link) => link.type));

          return [
            {
              kind: 'note',
              noteID: toNoteID(row.noteID),
              title: content.title,
              types: [...types],
            },
          ];
        }),
      });
    },
  };
}
