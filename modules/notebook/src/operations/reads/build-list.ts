import { done } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { NOTES_PER_PAGE, READS_NOTES } from '../../constants.ts';
import { listInput } from '../../inputs/list-input.ts';
import type { ListInput } from '../../inputs/list-input.ts';
import { hasEveryTag } from '../../notes/has-every-tag.ts';
import { buildReader } from '../../reads/build-reader.ts';
import { isNoteShown } from '../../reads/is-note-shown.ts';
import {
  buildDamagedSummary,
  buildNoteSummary,
  damagedSummary,
  noteSummary,
  readLinkedFromCounts,
} from '../../reads/note-summary.ts';
import { pickNoteSources } from '../../reads/pick-note-sources.ts';
import { readNoteContents } from '../../reads/read-note-contents.ts';
import { readNoteRows } from '../../reads/read-note-row.ts';
import type { NoteRow, NotebookParts, NotebookScope } from '../../types.ts';

const listOutput = z.strictObject({
  notes: z.array(z.discriminatedUnion('kind', [noteSummary, damagedSummary])),

  // what to pass as after for the next page, or null after the last
  next: z.string().nullable(),
});

type ListOutput = z.infer<typeof listOutput>;

// Private notes go first, by the table alone, so none of them is opened or counted for a reader who
// doesn't see them.
export function buildList(parts: NotebookParts): Operation<NotebookScope, ListInput, ListOutput> {
  return {
    description:
      "Lists the notes in your notebook by their last edit, 20 a page, and returns each with its ID, title, tags, version and how many notes link to it. Use it to see what the notebook holds, or to find old notes to tidy with order oldest. To look for something, use notebook_find. When next is not null, more notes are left. A note marked damaged can't be read, and can still be forgotten.",
    input: listInput,
    content: ['tags'],
    output: listOutput,
    impact: () => READS_NOTES,
    describe: () => ({ sentence: 'List notes', fields: [] }),
    isPrivate: (_input, output) => output.notes.some((note) => note.isPrivate),
    sources: (output, opened) =>
      pickNoteSources(
        opened,
        output.notes.map((note) => note.noteID),
      ),
    apply: async (tx, input) => {
      const reader = buildReader(parts, tx.action, input.showPrivate);

      const rows = await readNoteRows(tx);

      const compare = input.order === 'oldest' ? compareOldest : compareNewest;

      const listed = [...rows.values()]
        .filter((row) => isNoteShown(reader, row) && (input.include === 'all' || !row.isRetired))
        .toSorted(compare);

      const tags = input.tags ?? [];
      const matching = tags.length === 0 ? listed : await readTagged(tx, listed, tags);
      const left = input.after === undefined ? matching : pickAfter(matching, input);
      const page = left.slice(0, NOTES_PER_PAGE);

      const contents = await readNoteContents(
        tx,
        page.map((row) => row.noteID),
      );

      const counts = await readLinkedFromCounts(tx, reader, rows);

      const last = page.at(-1);

      return done({
        notes: page.map((row) => {
          const content = contents.get(row.noteID) ?? null;

          return content === null
            ? buildDamagedSummary(row, counts)
            : buildNoteSummary(row, content, counts);
        }),
        next: left.length > NOTES_PER_PAGE && last !== undefined ? toCursor(last) : null,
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

// The tags of a note that can't be read are unknown, so it matches none.
async function readTagged(
  tx: Parameters<typeof readNoteContents>[0],
  rows: readonly NoteRow[],
  tags: readonly string[],
): Promise<NoteRow[]> {
  const contents = await readNoteContents(
    tx,
    rows.map((row) => row.noteID),
  );

  return rows.filter((row) => hasEveryTag(contents.get(row.noteID)?.tags ?? [], tags));
}

// By place and not by finding the note, because the last note of the page before may have gone since.
function pickAfter(rows: readonly NoteRow[], input: ListInput): readonly NoteRow[] {
  const [editedAt = '', noteID = ''] = (input.after ?? '').split('/');
  const last = { editedAtMs: Number(editedAt), noteID };
  const compare = input.order === 'oldest' ? compareOldest : compareNewest;

  return rows.filter((row) => compare(row, last) > 0);
}

function toCursor(row: Place): string {
  return `${String(row.editedAtMs)}/${row.noteID}`;
}
