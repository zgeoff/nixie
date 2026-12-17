import type { WriteTx } from '@heynixie/core';
import { isNoteVisible } from '../state/is-note-visible.ts';
import { parseNoteRow } from '../state/parse-note-row.ts';
import { toNoteSummary } from '../state/to-note-summary.ts';
import type { FindNotesInput, NoteRow, NoteSummary, PageCursor } from '../types.ts';
import type { ListedFilter } from './collect-listed-states.ts';
import { collectListedStates } from './collect-listed-states.ts';
import { isContentMatched } from './is-content-matched.ts';
import { readNoteContent } from './read-note-content.ts';

// Structural rows read per query while scanning, so a find that fills its page early stops early.
const SCAN_ROWS = 200;

// A list is a find with no text or tag. Both return the most recently edited notes first, ties in
// note ID order, starting after the cursor. The indexed state and privacy decide which notes are
// opened at all; each note's current event is opened once, in order, until the page is full.
export function readMatchingSummaries(tx: WriteTx, query: FindNotesInput): NoteSummary[] {
  const filter = collectListedStates(tx.actor.role, query.include ?? 'current');
  const limit = query.limit ?? Number.POSITIVE_INFINITY;
  const summaries: NoteSummary[] = [];
  let cursor = query.after;

  for (;;) {
    const rows = readListedRows(tx, filter, cursor);

    for (const row of rows) {
      const content = isNoteVisible(tx.actor.role, row) ? readNoteContent(tx, row) : undefined;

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

    cursor = { editedAtMs: last.edited_at_ms, noteID: last.note_id };
  }
}

function readListedRows(
  tx: WriteTx,
  filter: ListedFilter,
  cursor: PageCursor | undefined,
): NoteRow[] {
  const placeholders = filter.states.map(() => '?').join(', ');
  const privateLimit = filter.isPrivateListed ? 1 : 0;
  const listed = `SELECT * FROM notebook_notes WHERE state IN (${placeholders}) AND is_private <= ?`;
  const order = 'ORDER BY edited_at_ms DESC, note_id LIMIT ?';

  const found =
    cursor === undefined
      ? tx.all(`${listed} ${order}`, ...filter.states, privateLimit, SCAN_ROWS)
      : tx.all(
          `${listed} AND (edited_at_ms < ? OR (edited_at_ms = ? AND note_id > ?)) ${order}`,
          ...filter.states,
          privateLimit,
          cursor.editedAtMs,
          cursor.editedAtMs,
          cursor.noteID,
          SCAN_ROWS,
        );

  return found.map((row) => parseNoteRow(row));
}
