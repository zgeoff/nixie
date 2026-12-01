import type { Kysely } from 'kysely';
import type { NotebookTables } from '../types';

// each active retired note's UUID mapped to the time it was retired
export async function readRetiredNotes(db: Kysely<unknown>): Promise<ReadonlyMap<string, number>> {
  const rows = await db
    .$extendTables<NotebookTables>()
    .selectFrom('notebook_notes')
    .select(['note_id', 'retired_at'])
    .where('state', '=', 'active')
    .where('retired_at', 'is not', null)
    .execute();

  return new Map(
    rows.flatMap((row) =>
      row.retired_at === null ? [] : [[row.note_id, row.retired_at] as const],
    ),
  );
}
