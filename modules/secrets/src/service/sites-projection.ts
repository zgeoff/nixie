import type { ActionID, Migration, Projection } from '@heynixie/kernel';
import type { LocksTables } from '../lock/locks-projection.ts';
import type { PendingSignInsTables } from '../sign-in/pending-sign-ins-projection.ts';
import type { SecretsTables } from '../stored/types.ts';
import { parseChangedClear } from './parse-changed-clear.ts';
import { parseRemovedClear } from './parse-removed-clear.ts';
import { parseSignedInClear } from './parse-signed-in-clear.ts';
import type { SignedInClear } from './parse-signed-in-clear.ts';

// What the provider made of the last request, in v1's words. not-attempted: it has no provider to
// tell.
export type RemovalOutcome = 'confirmed' | 'refused' | 'unknown' | 'not-attempted';

interface SitesTables {
  // the event that seals where a secret may go, for one that doesn't use its feature's default
  readonly secrets_sites: { ref: string; event_id: string; subject_id: string; seq: number };
  readonly secrets_removals: { ref: string; outcome: RemovalOutcome; at_ms: number };

  // the last action that signed in or changed the sign-in, which its renewals name to the rules
  readonly secrets_sign_ins: { ref: string; action_id: ActionID };
}

export type ServiceTables = SecretsTables<'secrets', 'secret'> &
  SitesTables &
  PendingSignInsTables &
  LocksTables;

export const SITES_KINDS = {
  changed: 'secrets.sites-changed',
  removed: 'secrets.removed',
  signedIn: 'secrets.signed-in',
} as const;

export const SITES_MIGRATION: Migration = {
  name: 'create-sites',
  up: async (db) => {
    await db.schema
      .createTable('secrets_sites')
      .addColumn('ref', 'text', (column) => column.primaryKey())
      .addColumn('event_id', 'text', (column) => column.notNull())
      .addColumn('subject_id', 'text', (column) => column.notNull())
      .addColumn('seq', 'integer', (column) => column.notNull())
      .execute();

    await db.schema
      .createTable('secrets_removals')
      .addColumn('ref', 'text', (column) => column.primaryKey())
      .addColumn('outcome', 'text', (column) => column.notNull())
      .addColumn('at_ms', 'integer', (column) => column.notNull())
      .execute();
  },
};

type Event = Parameters<Projection<ServiceTables>['apply']>[1];

type Writer = Parameters<Projection<ServiceTables>['apply']>[0];

export const SITES_PROJECTION: Projection<ServiceTables> = {
  name: 'sites',
  version: 2,
  kinds: Object.values(SITES_KINDS),
  reset: async (db) => {
    await db.deleteFrom('secrets_sites').execute();
    await db.deleteFrom('secrets_removals').execute();
    await db.deleteFrom('secrets_sign_ins').execute();
  },
  apply: async (db, event) => {
    if (event.kind === SITES_KINDS.changed) {
      await writeChanged(db, event);

      return;
    }

    if (event.kind === SITES_KINDS.signedIn) {
      await writeSignedIn(db, parseSignedInClear(event.kind, event.clear));

      return;
    }

    const removal = parseRemovedClear(event.kind, event.clear);

    await db.deleteFrom('secrets_sites').where('ref', '=', removal.ref).execute();
    await db.deleteFrom('secrets_sign_ins').where('ref', '=', removal.ref).execute();

    await db
      .insertInto('secrets_removals')
      .values({ ref: removal.ref, outcome: removal.outcome, at_ms: event.atMs })
      .execute();
  },

  // The row stays, so a secret whose own sites were forgotten goes nowhere, and never to the
  // default.
  forget: async (db, event) => {
    if (event.kind === SITES_KINDS.changed) {
      await writeChanged(db, event);
    }
  },
};

// Only a newer event moves the row, since a change forgets the one before it after writing its own.
async function writeChanged(
  db: Writer,
  event: Pick<Event, 'clear' | 'eventID' | 'kind' | 'subject' | 'seq'>,
): Promise<void> {
  const row = { event_id: event.eventID, subject_id: event.subject.id, seq: event.seq };
  const ref = parseChangedClear(event.kind, event.clear).ref;

  const isRemoved = await db
    .selectFrom('secrets_removals')
    .select('ref')
    .where('ref', '=', ref)
    .executeTakeFirst();

  if (isRemoved !== undefined) {
    return;
  }

  await db
    .insertInto('secrets_sites')
    .values({ ref, ...row })
    .onConflict((conflict) =>
      conflict.column('ref').doUpdateSet(row).where('secrets_sites.seq', '<', row.seq),
    )
    .execute();
}

async function writeSignedIn(db: Writer, signIn: SignedInClear): Promise<void> {
  const actionID = signIn.actionID;

  if (actionID === null) {
    await db.deleteFrom('secrets_sign_ins').where('ref', '=', signIn.ref).execute();

    return;
  }

  await db
    .insertInto('secrets_sign_ins')
    .values({ ref: signIn.ref, action_id: actionID })
    .onConflict((conflict) => conflict.column('ref').doUpdateSet({ action_id: actionID }))
    .execute();
}
