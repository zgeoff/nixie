import { done } from '@heynixie/kernel';
import type { Operation, ReadTx } from '@heynixie/kernel';
import { isWhose } from '@heynixie/versions';
import { z } from 'zod';
import { NOTES_PER_PAGE, READS_NOTES } from '../../constants.ts';
import { listInput } from '../../inputs/list-input.ts';
import type { ListInput } from '../../inputs/list-input.ts';
import { hasEveryTag } from '../../notes/has-every-tag.ts';
import { buildNoteSummary, noteSummary, readLinkedFromCounts } from '../../reads/note-summary.ts';
import { pickNoteSources } from '../../reads/pick-note-sources.ts';
import { readAsker } from '../../reads/read-asker.ts';
import { readNoteContents } from '../../reads/read-note-contents.ts';
import { readNoteRows } from '../../reads/read-note-row.ts';
import type { CurrentNote } from '../../reads/read-note.ts';
import type { NoteRow, NotebookParts, NotebookScope } from '../../types.ts';

const listOutput = z.strictObject({
  notes: z.array(noteSummary),

  // what to pass as after for the next page, or null after the last
  next: z.string().nullable(),
});

type ListOutput = z.infer<typeof listOutput>;

export function buildList(parts: NotebookParts): Operation<NotebookScope, ListInput, ListOutput> {
  return {
    description:
      'Lists the notes in your notebook by their last edit, 20 a page, and returns each with its ID, title, tags, version and how many notes link to it. Use it to see what the notebook holds, or to find old notes to tidy with order oldest. To look for something, use notebook_find. When next is not null, more notes are left.',
    input: listInput,
    content: ['tags'],
    output: listOutput,
    impact: () => READS_NOTES,
    describe: () => ({ sentence: 'List notes', fields: [] }),
    sources: (output, opened) =>
      pickNoteSources(
        opened,
        output.notes.map((note) => note.noteID),
      ),
    apply: async (tx, input) => {
      const asker = await readAsker(tx, parts, tx.action.actor);

      // links count from every note within reach, whatever the list is narrowed to
      const rows = await readNoteRows(tx, asker);

      const narrowed = [...rows.values()].filter((row) => isWhose(row, input.whose));
      const compare = input.order === 'oldest' ? compareOldest : compareNewest;

      const listed = narrowed
        .filter(
          (row) =>
            (input.isPrivate === undefined || row.isPrivate === input.isPrivate) &&
            (input.include === 'all' || !row.isRetired),
        )
        .toSorted(compare);

      const left = await readMatching(tx, pickAfter(listed, input), input.tags ?? []);

      const page = left.slice(0, NOTES_PER_PAGE);

      const counts = await readLinkedFromCounts(tx, rows);

      const last = page.at(-1);

      return done({
        notes: page.map((note) => buildNoteSummary(note.row, note.content, counts)),
        next: left.length > NOTES_PER_PAGE && last !== undefined ? toCursor(last.row) : null,
      });
    },
  };
}

type Place = Pick<NoteRow, 'editedAtMs' | 'noteID'>;

function compareOldest(left: Place, right: Place): number {
  return left.editedAtMs - right.editedAtMs || left.noteID.localeCompare(right.noteID);
}

function compareNewest(left: Place, right: Place): number {
  return compareOldest(right, left);
}

// Notes that carry every tag. A note that can't be read is unknown, so it stays out and takes no place
// on the page.
async function readMatching(
  tx: ReadTx<NotebookScope>,
  rows: readonly NoteRow[],
  tags: readonly string[],
): Promise<CurrentNote[]> {
  const contents = await readNoteContents(
    tx,
    rows.map((row) => row.noteID),
  );

  return rows.flatMap((row) => {
    const content = contents.get(row.noteID) ?? null;

    return content === null || !hasEveryTag(content.tags, tags) ? [] : [{ row, content }];
  });
}

// By place and not by finding the note, because the last note of the page before may have gone since.
function pickAfter(rows: readonly NoteRow[], input: ListInput): readonly NoteRow[] {
  if (input.after === undefined) {
    return rows;
  }

  const [editedAt = '', noteID = ''] = input.after.split('/');
  const last = { editedAtMs: Number(editedAt), noteID };
  const compare = input.order === 'oldest' ? compareOldest : compareNewest;

  return rows.filter((row) => compare(row, last) > 0);
}

function toCursor(row: Place): string {
  return `${String(row.editedAtMs)}/${row.noteID}`;
}
