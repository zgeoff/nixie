import type { WriteTx } from '@heynixie/core';
import { isNoteVisible } from '../state/is-note-visible.ts';
import { parseNoteRow } from '../state/parse-note-row.ts';
import { toNoteSummary } from '../state/to-note-summary.ts';
import type { FindNotesInput, NoteSummary } from '../types.ts';
import { collectListedStates } from './collect-listed-states.ts';
import { isContentMatched } from './is-content-matched.ts';
import { readNoteContent } from './read-note-content.ts';

// A list is a find with no text or tag. Both return the most recently edited notes first. The
// indexed state and privacy decide which notes are opened at all; only those notes' current
// events are opened, once each, to match text and tags and to show titles.
export function readMatchingSummaries(tx: WriteTx, query: FindNotesInput): NoteSummary[] {
  const filter = collectListedStates(tx.actor.role, query.include ?? 'current');
  const placeholders = filter.states.map(() => '?').join(', ');
  const privateLimit = filter.isPrivateListed ? 1 : 0;

  const rows = tx
    .all(
      `SELECT * FROM notebook_notes WHERE state IN (${placeholders}) AND is_private <= ?
        ORDER BY edited_at_ms DESC, note_id`,
      ...filter.states,
      privateLimit,
    )
    .map((row) => parseNoteRow(row))
    .filter((row) => isNoteVisible(tx.actor.role, row));

  return rows.flatMap((row) => {
    const content = readNoteContent(tx, row);

    return isContentMatched(query, content) ? [toNoteSummary(row, content)] : [];
  });
}
