import type { ReadTransaction } from '@heynixie/storage';
import { sql } from 'kysely';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import type { OwnedEventMigrations } from '../types.ts';
import { pickEventMigrationSteps } from './pick-event-migration-steps.ts';
import type { EventMigrationPlan } from './pick-event-migration-steps.ts';

// A store from before the log recorded event migrations has no table of them, and has run none.
export async function readEventMigrationPlan(
  tx: ReadTransaction,
  declared: readonly OwnedEventMigrations[],
): Promise<EventMigrationPlan> {
  const db = EVENTS_OWNER.toTables(tx);

  const tables = await sql`
    select name from sqlite_schema where name = 'events_migrations'`.execute(db);

  const recorded =
    tables.rows.length === 0 ? [] : await db.selectFrom('events_migrations').selectAll().execute();

  return pickEventMigrationSteps(recorded, declared);
}
