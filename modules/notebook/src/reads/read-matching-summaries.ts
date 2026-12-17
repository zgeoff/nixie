import type { ReadTx } from '@heynixie/kernel';
import type { ListedFilter } from '../decide/collect-listed-states.ts';
import { collectListedStates } from '../decide/collect-listed-states.ts';
import type { ContentQuery } from '../decide/is-content-matched.ts';
import { isContentMatched } from '../decide/is-content-matched.ts';
import { isNoteVisible } from '../decide/is-note-visible.ts';
import type { NoteContent, NoteRow, NotebookScope } from '../types.ts';
import type { NoteSummary } from '../views/note-view-schema.ts';
import { toNoteID } from '../views/to-note-id.ts';
import { readNoteContent } from './read-note-content.ts';
import { selectNoteRows, toNoteRow } from './read-note-row.ts';

// Where the next page starts: the edited time and note ID of the last note on the page before.
interface PageCursor {
  readonly editedAtMs: number;
  readonly noteID: string;
}

export interface SummaryQuery extends ContentQuery {
  readonly include?: 'current' | 'all' | undefined;
  readonly limit?: number | undefined;
  readonly after?: PageCursor | undefined;
}

// Structural rows read per query while scanning, so a find that fills its page early stops early.
const SCAN_ROWS = 200;

// A list is a find with no text or tag. Both return the most recently edited notes first, ties in
// note ID order, starting after the cursor. The indexed state and privacy decide which notes are
// opened at all; each note's current event is opened once, in order, until the page is full.
export async function readMatchingSummaries(
  tx: ReadTx<NotebookScope>,
  query: SummaryQuery,
  isAssistant: boolean,
): Promise<NoteSummary[]> {
  const filter = collectListedStates(isAssistant, query.include ?? 'current');
  const limit = query.limit ?? Number.POSITIVE_INFINITY;
  const summaries: NoteSummary[] = [];
  let cursor = query.after;

  for (;;) {
    const rows = await readListedRows(tx, filter, cursor);

    for (const row of rows) {
      const content = isNoteVisible(isAssistant, row) ? await readNoteContent(tx, row) : undefined;

      if (content !== undefined && isContentMatched(query, content)) {
        summaries.push(toNoteSummary(row, content));
      }

      if (summaries.length >= limit) {
        return summaries;
      }
    }

    const last = rows.at(-1);

    if (rows.length < SCAN_ROWS || last === undefined) {
      return summaries;
    }

    cursor = { editedAtMs: last.editedAtMs, noteID: last.noteID };
  }
}

async function readListedRows(
  tx: ReadTx<NotebookScope>,
  filter: ListedFilter,
  cursor: PageCursor | undefined,
): Promise<NoteRow[]> {
  const maxPrivate = filter.isPrivateListed ? 1 : 0;

  let query = selectNoteRows(tx)
    .where('notes.state', 'in', [...filter.states])
    .where('notes.is_private', '<=', maxPrivate);

  if (cursor !== undefined) {
    query = query.where((where) =>
      where.or([
        where('notes.edited_at_ms', '<', cursor.editedAtMs),
        where.and([
          where('notes.edited_at_ms', '=', cursor.editedAtMs),
          where('notes.note_id', '>', cursor.noteID),
        ]),
      ]),
    );
  }

  const rows = await query
    .orderBy('notes.edited_at_ms', 'desc')
    .orderBy('notes.note_id')
    .limit(SCAN_ROWS)
    .execute();

  return rows.map((row) => toNoteRow(row));
}

// content is null only for a forgotten note, which shows no title and no tags.
function toNoteSummary(row: NoteRow, content: NoteContent | null): NoteSummary {
  return {
    noteID: toNoteID(row.noteID),
    shortID: row.shortID,
    state: row.state,
    version: row.version,
    title: content?.title ?? null,
    tags: [...(content?.tags ?? [])],
    isPrivate: row.isPrivate,
    editedAtMs: row.editedAtMs,
  };
}
