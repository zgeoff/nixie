import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import { countRows } from './count-rows.ts';
import { readMarkRow } from './read-mark-row.ts';

type JoinRefusal = 'no-mark' | 'apart-incomplete';

export type Joined =
  | { readonly kind: 'joined' }
  | { readonly kind: 'refused'; readonly reason: JoinRefusal };

export interface JoinRequest {
  readonly apartPath: string;
  readonly tables: readonly string[];
}

// Both files must carry the same mark and the second must hold every row the writer counted.
export async function writeJoined(db: Kysely<unknown>, request: JoinRequest): Promise<Joined> {
  await sql`attach ${request.apartPath} as apart`.execute(db);

  try {
    const data = await readMarkRow(db, 'main');
    const apart = await readMarkRow(db, 'apart');

    if (data === null || apart === null || !Bun.deepEquals(data, apart)) {
      return { kind: 'refused', reason: 'no-mark' };
    }

    if ((await countRows(db, 'apart', request.tables)) !== apart.apartRows) {
      return { kind: 'refused', reason: 'apart-incomplete' };
    }

    for (const table of request.tables) {
      await sql`insert or ignore into ${sql.id('main', table)} select * from ${sql.id('apart', table)}`.execute(
        db,
      );
    }

    return { kind: 'joined' };
  } finally {
    await sql`detach apart`.execute(db);
  }
}
