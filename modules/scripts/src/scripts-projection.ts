import type { Projection } from '@heynixie/kernel';
import { sql } from 'kysely';
import type { Kysely } from 'kysely';
import { z } from 'zod';
import type { ScriptsTables } from './types.ts';

export async function createScriptsTables(db: Kysely<ScriptsTables>): Promise<void> {
  await sql`CREATE TABLE scripts_scripts (
    script_id TEXT PRIMARY KEY, starter_id TEXT NOT NULL, event_id TEXT NOT NULL,
    started_at_ms INTEGER NOT NULL, operations TEXT, zone TEXT, state TEXT NOT NULL,
    is_told INTEGER NOT NULL, outcome_event_id TEXT
  ) STRICT`.execute(db);

  await sql`CREATE TABLE scripts_heard (
    script_id TEXT NOT NULL, position INTEGER NOT NULL, operation TEXT NOT NULL,
    count INTEGER NOT NULL, kind TEXT NOT NULL, event_id TEXT,
    PRIMARY KEY (script_id, position)
  ) STRICT`.execute(db);
}

const STARTED = z.object({ starterID: z.string(), atMs: z.number() });
const OPENED = z.object({ operations: z.array(z.string()), zone: z.string() });

const HEARD_ONE = z.object({
  operation: z.string(),
  count: z.number(),
  kind: z.string(),

  // Whether this event's payload holds the answer.
  isHere: z.boolean(),
});

const HEARD = z.object({ after: z.number(), heard: z.array(HEARD_ONE) });
const OUTCOME = z.object({ scriptID: z.string() });

export const SCRIPTS_PROJECTION: Projection<ScriptsTables> = {
  name: 'scripts',
  version: '1',
  kinds: [
    'scripts.started',
    'scripts.opened',
    'scripts.heard',
    'scripts.waits',
    'scripts.told',
    'scripts.ended',
  ],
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
          operations: null,
          zone: null,
          state: 'running',
          is_told: 0,
          outcome_event_id: null,
        })
        .execute();
    } else if (event.kind === 'scripts.opened') {
      const clear = OPENED.parse(event.clear);

      await db
        .updateTable('scripts_scripts')
        .set({ operations: JSON.stringify(clear.operations), zone: clear.zone })
        .where('script_id', '=', id)
        .execute();
    } else if (event.kind === 'scripts.heard') {
      const clear = HEARD.parse(event.clear);

      for (const [index, one] of clear.heard.entries()) {
        await db
          .insertInto('scripts_heard')
          .values({
            script_id: id,
            position: clear.after + index,
            operation: one.operation,
            count: one.count,
            kind: one.kind,
            event_id: one.isHere ? event.eventID : null,
          })
          .execute();
      }
    } else if (event.kind === 'scripts.told') {
      await db
        .updateTable('scripts_scripts')
        .set({ is_told: 1 })
        .where('script_id', '=', id)
        .execute();
    } else {
      await db
        .updateTable('scripts_scripts')
        .set({
          state: event.kind === 'scripts.ended' ? 'ended' : 'waiting',
          outcome_event_id: event.eventID,
        })
        .where('script_id', '=', OUTCOME.parse(event.clear).scriptID)
        .execute();
    }
  },

  // Every row comes from clear fields, so a forget of the words changes none.
  forget: async () => {},
};
