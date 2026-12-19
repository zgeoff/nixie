import type { Projection } from '@heynixie/kernel';
import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import type { ScriptsTables } from './types.ts';

const STARTED = z.object({ starterID: z.string(), atMs: z.number() });
const HEARD = z.object({ count: z.number(), operation: z.string(), kind: z.string() });
const WAITS = z.object({ operation: z.string() });
const ENDED = z.object({ scriptID: z.string() });

export async function createScriptsTables(db: Kysely<ScriptsTables>): Promise<void> {
  await sql`CREATE TABLE scripts_scripts (
    script_id TEXT PRIMARY KEY, starter_id TEXT NOT NULL, event_id TEXT NOT NULL,
    started_at_ms INTEGER NOT NULL, state TEXT NOT NULL, waits_for TEXT,
    is_told INTEGER NOT NULL, ended_event_id TEXT
  ) STRICT`.execute(db);

  await sql`CREATE TABLE scripts_heard (
    script_id TEXT NOT NULL, count INTEGER NOT NULL, operation TEXT NOT NULL, kind TEXT NOT NULL,
    PRIMARY KEY (script_id, count)
  ) STRICT`.execute(db);
}

export const SCRIPTS_PROJECTION: Projection<ScriptsTables> = {
  name: 'scripts',
  version: '1',
  kinds: ['scripts.started', 'scripts.heard', 'scripts.waits', 'scripts.told', 'scripts.ended'],
  reset: async (db) => {
    await db.deleteFrom('scripts_heard').execute();
    await db.deleteFrom('scripts_scripts').execute();
  },
  apply: async (db, event) => {
    const id = event.subject.id;

    if (event.kind === 'scripts.started') {
      const clear = STARTED.parse(event.clear);

      await db
        .insertInto('scripts_scripts')
        .values({
          script_id: id,
          starter_id: clear.starterID,
          event_id: event.eventID,
          started_at_ms: clear.atMs,
          state: 'running',
          waits_for: null,
          is_told: 0,
          ended_event_id: null,
        })
        .execute();
    } else if (event.kind === 'scripts.heard') {
      await db
        .insertInto('scripts_heard')
        .values({ script_id: id, ...HEARD.parse(event.clear) })
        .execute();
    } else if (event.kind === 'scripts.ended') {
      await db
        .updateTable('scripts_scripts')
        .set({ state: 'ended', waits_for: null, ended_event_id: event.eventID })
        .where('script_id', '=', ENDED.parse(event.clear).scriptID)
        .execute();
    } else if (event.kind === 'scripts.waits') {
      await db
        .updateTable('scripts_scripts')
        .set({ state: 'waiting', waits_for: WAITS.parse(event.clear).operation })
        .where('script_id', '=', id)
        .execute();
    } else {
      await db
        .updateTable('scripts_scripts')
        .set({ is_told: 1 })
        .where('script_id', '=', id)
        .execute();
    }
  },

  // Every row comes from clear fields, so a forget of the words changes none.
  forget: async () => {},
};
