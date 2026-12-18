import type { Migration, Projection } from '@heynixie/kernel';
import { z } from 'zod';
import type { SecretsTables } from '../stored/types.ts';

// What the provider made of the last request, in v1's words. not-attempted: it has no provider to tell.
export type EndingOutcome = 'confirmed' | 'refused' | 'unknown' | 'not-attempted';

export interface HoldingsTables {
  // the event that seals where a secret may go, for one that doesn't use its feature's default
  readonly secrets_bindings: { ref: string; event_id: string; subject_id: string; seq: number };
  readonly secrets_off: { ref: string };
  readonly secrets_endings: { ref: string; outcome: EndingOutcome; at_ms: number };
}

export type ServiceTables = SecretsTables<'secrets', 'secret'> & HoldingsTables;

export const HOLDING_KINDS = {
  bound: 'secrets.bound',
  turnedOff: 'secrets.turned-off',
  turnedOn: 'secrets.turned-on',
  ended: 'secrets.ended',
} as const;

export const HOLDINGS_MIGRATION: Migration = {
  name: 'create-holdings',
  up: async (db) => {
    await db.schema
      .createTable('secrets_bindings')
      .addColumn('ref', 'text', (column) => column.primaryKey())
      .addColumn('event_id', 'text', (column) => column.notNull())
      .addColumn('subject_id', 'text', (column) => column.notNull())
      .addColumn('seq', 'integer', (column) => column.notNull())
      .execute();

    await db.schema
      .createTable('secrets_off')
      .addColumn('ref', 'text', (column) => column.primaryKey())
      .execute();

    await db.schema
      .createTable('secrets_endings')
      .addColumn('ref', 'text', (column) => column.primaryKey())
      .addColumn('outcome', 'text', (column) => column.notNull())
      .addColumn('at_ms', 'integer', (column) => column.notNull())
      .execute();
  },
};

const named = z.object({ ref: z.string() });

const ended = named.extend({
  outcome: z.enum(['confirmed', 'refused', 'unknown', 'not-attempted']),
});

type Event = Parameters<Projection<ServiceTables>['apply']>[1];

type Writer = Parameters<Projection<ServiceTables>['apply']>[0];

export const HOLDINGS_PROJECTION: Projection<ServiceTables> = {
  name: 'holdings',
  version: '1',
  kinds: Object.values(HOLDING_KINDS),
  reset: async (db) => {
    await db.deleteFrom('secrets_bindings').execute();
    await db.deleteFrom('secrets_off').execute();
    await db.deleteFrom('secrets_endings').execute();
  },
  apply: async (db, event) => {
    if (event.kind === HOLDING_KINDS.bound) {
      await writeBound(db, event);

      return;
    }

    const ref = named.parse(event.clear).ref;

    if (event.kind === HOLDING_KINDS.turnedOff) {
      await db
        .insertInto('secrets_off')
        .values({ ref })
        .onConflict((conflict) => conflict.column('ref').doNothing())
        .execute();

      return;
    }

    await db.deleteFrom('secrets_off').where('ref', '=', ref).execute();

    if (event.kind === HOLDING_KINDS.ended) {
      const outcome = ended.parse(event.clear).outcome;

      await db.deleteFrom('secrets_bindings').where('ref', '=', ref).execute();
      await db.insertInto('secrets_endings').values({ ref, outcome, at_ms: event.atMs }).execute();
    }
  },

  // The row stays, so a secret whose own sites were forgotten goes nowhere, and never to the default.
  forget: async (db, event) => {
    if (event.kind === HOLDING_KINDS.bound) {
      await writeBound(db, event);
    }
  },
};

// Only a newer event moves the row, since a change forgets the one before it after writing its own.
async function writeBound(
  db: Writer,
  event: Pick<Event, 'clear' | 'eventID' | 'subject' | 'seq'>,
): Promise<void> {
  const row = { event_id: event.eventID, subject_id: event.subject.id, seq: event.seq };
  const ref = named.parse(event.clear).ref;

  const isEnded = await db
    .selectFrom('secrets_endings')
    .select('ref')
    .where('ref', '=', ref)
    .executeTakeFirst();

  if (isEnded !== undefined) {
    return;
  }

  await db
    .insertInto('secrets_bindings')
    .values({ ref, ...row })
    .onConflict((conflict) =>
      conflict.column('ref').doUpdateSet(row).where('secrets_bindings.seq', '<', row.seq),
    )
    .execute();
}
