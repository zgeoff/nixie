import type { ReadTx } from '@heynixie/kernel';
import { readHappenedText } from '../state/read-happened-text.ts';
import type { CodingScope, NoteLabel } from '../types.ts';
import { parseNotesPlace } from './parse-notes-place.ts';

export interface NotesPage {
  readonly notes: readonly {
    readonly atMs: number;
    readonly label: NoteLabel;
    readonly text: string;

    // Which part of a note that is too long for one page.
    readonly part?: number;
  }[];

  // Where the next page begins, or null on the last.
  readonly next: string | null;
}

const PAGE_NOTES = 20;
const PAGE_CHARS = 8000;

// The saved notes of a session, newest first, from nixie's own store. Null for a place that no page
// gave.
export async function readNotes(
  tx: ReadTx<CodingScope>,
  sessionID: string,
  before: string | undefined,
): Promise<NotesPage | null> {
  const place = before === undefined ? null : parseNotesPlace(before);

  if (before !== undefined && place === null) {
    return null;
  }

  const rows = await tx.db
    .selectFrom('coding_history')
    .select(['event_id', 'seq', 'kind', 'at_ms'])
    .where('session_id', '=', sessionID)
    .where('kind', 'in', ['progress', 'blocked', 'decision'])
    .$if(place !== null, (query) => query.where('seq', '<=', place?.seq ?? 0))
    .orderBy('seq', 'desc')
    .limit(PAGE_NOTES + 1)
    .execute();

  const texts = await readHappenedText(
    tx,
    rows.map((row) => row.event_id),
  );

  const notes: NotesPage['notes'][number][] = [];
  let room = PAGE_CHARS;

  for (const row of rows) {
    const label = pickLabel(row.kind);
    const characters = (texts.get(row.event_id) ?? '').match(/./gsu) ?? [];
    const part = place?.seq === row.seq ? place.part : 1;
    const start = (part - 1) * PAGE_CHARS;

    if (part > 1 && start >= characters.length) {
      return null;
    }

    const left = characters.length - start;

    if (notes.length === PAGE_NOTES || (notes.length > 0 && left > room)) {
      return { notes, next: `${String(row.seq)}.1` };
    }

    notes.push({
      atMs: row.at_ms,
      label,
      text: characters.slice(start, start + PAGE_CHARS).join(''),
      ...(characters.length > PAGE_CHARS ? { part } : {}),
    });

    if (left > PAGE_CHARS) {
      return { notes, next: `${String(row.seq)}.${String(part + 1)}` };
    }

    room -= left;
  }

  return { notes, next: null };
}

const LABELS: readonly NoteLabel[] = ['progress', 'blocked', 'decision'];

function pickLabel(kind: string): NoteLabel {
  return LABELS.find((label) => label === kind) ?? 'progress';
}
