import { parseStored } from '@heynixie/kernel';
import type { Projection } from '@heynixie/kernel';
import { z } from 'zod';
import type { ModelsTables } from '../types.ts';

export const ACCOUNT_KINDS = {
  created: 'models.account-created',
  catalogue: 'models.catalogue',
  activated: 'models.account-activated',
  refused: 'models.account-refused',
  accepted: 'models.account-accepted',
  retired: 'models.account-retired',
  allowed: 'models.use-allowed',
  revoked: 'models.use-revoked',
  imported: 'models.account-imported',
} as const;

const catalogue = z.object({ digest: z.string().nullable() });
const created = z.object({ provider: z.string() });

const activated = z.object({
  ref: z.string(),
  revision: z.int(),
  actionID: z.string().nullable(),
  fingerprint: z.string().nullable(),
  lastDay: z.string().nullable(),
  refusedAtMs: z.int().nullable(),
});

const allowed = z.object({
  connectionID: z.string(),
  purpose: z.string(),
  actionID: z.string().nullable(),
  importedEventID: z.string().nullable(),
});

const imported = z.object({
  slot: z.string(),
  subjectID: z.string().nullable(),
  connectionID: z.string().nullable(),
});

export const ACCOUNTS_PROJECTION: Projection<ModelsTables> = {
  name: 'connections',
  version: 1,
  kinds: Object.values(ACCOUNT_KINDS),
  reset: async (db) => {
    await db.deleteFrom('models_grants').execute();
    await db.deleteFrom('models_connections').execute();
    await db.deleteFrom('models_imports').execute();
  },
  apply: async (db, event) => {
    const kind = event.kind;
    const clear = event.clear;
    const subject = event.subject;
    const eventID = event.eventID;
    const seq = event.seq;

    if (kind === ACCOUNT_KINDS.created) {
      const provider = parseStored(kind, created, clear).provider;

      await db
        .insertInto('models_connections')
        .values({
          connection_id: subject.id,
          provider,
          label_event_id: eventID,
          created_seq: seq,
          connected_seq: null,
          ref: null,
          revision: 0,
          retired: 0,
          action_id: null,
          account_event_id: null,
          last_day: null,
          fingerprint: null,
          refused_at_ms: null,
        })
        .execute();

      return;
    }

    if (kind === ACCOUNT_KINDS.catalogue) {
      const data = parseStored(kind, catalogue, clear);

      const update =
        data.digest === null
          ? { stale: 1 }
          : { stale: 0, catalogue_event_id: eventID, catalogue_digest: data.digest };

      await db
        .updateTable('models_grants')
        .set(update)
        .where('grant_id', '=', subject.id)
        .execute();

      return;
    }

    if (kind === ACCOUNT_KINDS.activated) {
      await db
        .updateTable('models_grants')
        .set({ catalogue_event_id: null, catalogue_digest: null, stale: 0 })
        .where('connection_id', '=', subject.id)
        .execute();

      const data = parseStored(kind, activated, clear);

      await db
        .updateTable('models_connections')
        .set({
          ref: data.ref,
          revision: data.revision,
          connected_seq: seq,
          action_id: data.actionID,
          account_event_id: eventID,
          last_day: data.lastDay,
          fingerprint: data.fingerprint,
          refused_at_ms: data.refusedAtMs,
        })
        .where('connection_id', '=', subject.id)
        .execute();

      return;
    }

    if (kind === ACCOUNT_KINDS.refused || kind === ACCOUNT_KINDS.accepted) {
      await db
        .updateTable('models_connections')
        .set({ refused_at_ms: kind === ACCOUNT_KINDS.refused ? event.atMs : null })
        .where('connection_id', '=', subject.id)
        .execute();

      return;
    }

    if (kind === ACCOUNT_KINDS.retired) {
      await db
        .updateTable('models_connections')
        .set({ retired: 1, ref: null })
        .where('connection_id', '=', subject.id)
        .execute();

      await db.deleteFrom('models_grants').where('connection_id', '=', subject.id).execute();

      return;
    }

    if (kind === ACCOUNT_KINDS.allowed) {
      const grant = parseStored(kind, allowed, clear);

      await db
        .insertInto('models_grants')
        .values({
          grant_id: subject.id,
          catalogue_event_id: null,
          catalogue_digest: null,
          stale: 0,
          connection_id: grant.connectionID,
          purpose: grant.purpose,
          event_id: eventID,
          action_id: grant.actionID,
          imported_event_id: grant.importedEventID,
        })
        .execute();

      return;
    }

    if (kind === ACCOUNT_KINDS.revoked) {
      await db.deleteFrom('models_grants').where('grant_id', '=', subject.id).execute();

      return;
    }

    const source = parseStored(kind, imported, clear);

    await db
      .insertInto('models_imports')
      .values({
        slot: source.slot,
        subject_id: source.subjectID,
        connection_id: source.connectionID,
      })
      .execute();
  },
  forget: () => Promise.resolve(),
};
