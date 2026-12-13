import { sql } from 'kysely';
import { z } from 'zod';
import { readQueryRows } from '../read-query-rows';
import type { Migration } from '../types';

// Zero denotes the page. Checklist items start at one. Keep each old key so replay agrees with
// the migrated rows and the original link reasons stay readable.
export const notebookChecklistsMigration: Migration = {
  name: 'schedule note retirement and distinguish links from checklist items',
  up: async (tx) => {
    const columns = await readQueryRows(
      sql`select name from pragma_table_info('notebook_notes') where name = 'retire_at'`,
      tx,
      z.object({ name: z.string() }),
    );

    if (columns.length > 0) {
      return;
    }

    await sql`alter table notebook_notes add column retire_at integer`.execute(tx);

    await sql`create table notebook_item_links (
      link_key text not null unique,
      from_note_id text not null references notebook_notes (note_id),
      from_item integer not null default 0 check (from_item >= 0),
      target_kind text not null check (target_kind in ('note', 'memory', 'moment', 'event')),
      target_id text not null,
      type text not null check (type in ('supersedes', 'disputes', 'part-of', 'cites', 'related')),
      reason_seq integer references records (sequence),
      created_at integer not null,
      primary key (from_note_id, from_item, target_kind, target_id, type)
    ) strict`.execute(tx);

    await sql`insert into notebook_item_links
      (link_key, from_note_id, target_kind, target_id, type, reason_seq, created_at)
      select link_key, from_note_id, target_kind, target_id, type, reason_seq, created_at
      from notebook_links`.execute(tx);

    await sql`drop table notebook_links`.execute(tx);
    await sql`alter table notebook_item_links rename to notebook_links`.execute(tx);

    await sql`create index notebook_links_target on notebook_links (target_kind, target_id)`.execute(
      tx,
    );
  },
};
