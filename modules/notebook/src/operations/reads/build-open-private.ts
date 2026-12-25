import { done, field, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { formatChecklist } from '../../checklist/format-checklist.ts';
import { NOTE_SUBJECT_TYPE, PRIVATE_OPENED_KIND, READS_NOTES } from '../../constants.ts';
import { openPrivateInput } from '../../inputs/open-private-input.ts';
import type { OpenPrivateInput } from '../../inputs/open-private-input.ts';
import { getNoteText } from '../../notes/get-note-text.ts';
import { NOTEBOOK_NOTES } from '../../notes/notebook-notes.ts';
import { readNoteContent } from '../../reads/read-note-contents.ts';
import { readNoteRow } from '../../reads/read-note-row.ts';
import { readPrivateOpened } from '../../reads/read-private-opened.ts';
import { describeNoteRefusal } from '../../refusals/describe-note-refusal.ts';
import { noteRefusals } from '../../refusals/note-refusals.ts';
import type { NotebookScope } from '../../types.ts';

const openedOutput = z.strictObject({
  kind: z.literal('opened'),
  body: z.string(),

  // for a checklist, its text without the checked items
  openItems: z.string().nullable(),

  // the text of the version before, or null when there is none or it can't be read
  previousBody: z.string().nullable(),
  openedBeforeAtMs: field.time().nullable(),
});

const openRefusal = z.union([
  noteRefusals.notFound,
  noteRefusals.noVersion,
  noteRefusals.notPrivate,
]);

// For the user alone. It records that they opened the note, and never a word of it.
export function buildOpenPrivate(): Operation<
  NotebookScope,
  OpenPrivateInput,
  z.infer<typeof openedOutput>,
  z.infer<typeof openRefusal>
> {
  return {
    description: 'Opens the text of a private note.',
    input: openPrivateInput,
    content: [],
    output: openedOutput,
    refusal: openRefusal,
    describeRefusal: describeNoteRefusal,
    impact: () => READS_NOTES,
    recordsUse: [PRIVATE_OPENED_KIND],
    describe: () => ({ sentence: 'Open a private note', fields: [] }),
    isPrivate: () => true,
    apply: async (tx, input) => {
      const row = await readNoteRow(tx, input.noteID);

      if (row === null || (await readNoteContent(tx, row.noteID)) === null) {
        return refuse({ kind: 'not-found' });
      }

      const note = { type: NOTE_SUBJECT_TYPE, id: row.noteID } as const;
      const version = input.version ?? row.version;

      const read = await NOTEBOOK_NOTES.read(tx, note, version);

      if (read.kind === 'missing' || read.kind === 'forgotten') {
        return refuse({ kind: 'no-version', version: row.version });
      }

      if (!row.isPrivate) {
        return refuse({ kind: 'not-private' });
      }

      if (read.kind === 'damaged') {
        return refuse({ kind: 'not-found' });
      }

      const before = version > 1 ? await NOTEBOOK_NOTES.read(tx, note, version - 1) : null;

      const openedBeforeAtMs = await readPrivateOpened(tx, row);

      const content = read.item.body;

      await tx.append({ kind: PRIVATE_OPENED_KIND, subject: note, clear: { version } });

      return done({
        kind: 'opened',
        body: getNoteText(content),
        openItems:
          content.checklist === null
            ? null
            : formatChecklist(content.checklist, { includesChecked: false }),
        previousBody: before?.kind === 'found' ? getNoteText(before.item.body) : null,
        openedBeforeAtMs,
      });
    },
  };
}
