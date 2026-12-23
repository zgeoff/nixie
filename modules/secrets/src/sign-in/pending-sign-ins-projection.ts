import type { Migration, Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { parseRemovedClear } from '../service/parse-removed-clear.ts';
import { parseSignedInClear } from '../service/parse-signed-in-clear.ts';
import { SITES_KINDS } from '../service/sites-projection.ts';
import type { ServiceTables } from '../service/sites-projection.ts';
import { parseAskedClear } from './parse-asked-clear.ts';
import { parseSentClear } from './parse-sent-clear.ts';
import { parseTroubleClear } from './parse-trouble-clear.ts';
import { SIGN_IN_KINDS } from './sign-in-kinds.ts';

export interface PendingSignInsTables {
  // each sign-in that still waits for its return
  readonly secrets_pending_sign_ins: {
    sign_in_id: string;
    event_id: string;
    holder: string;
    session_id: string;
    state_digest: string;
    expires_at_ms: number;

    // 1 once its code may have left
    may_have_left: number;
  };

  // each kept sign-in whose renewals keep failing
  readonly secrets_failing_sign_ins: { ref: string };
}

export const PENDING_SIGN_INS_MIGRATION: Migration = {
  name: 'create-pending-sign-ins',
  up: async (db) => {
    await db.schema
      .createTable('secrets_pending_sign_ins')
      .addColumn('sign_in_id', 'text', (column) => column.primaryKey())
      .addColumn('event_id', 'text', (column) => column.notNull())
      .addColumn('holder', 'text', (column) => column.notNull())
      .addColumn('session_id', 'text', (column) => column.notNull())
      .addColumn('state_digest', 'text', (column) => column.notNull().unique())
      .addColumn('expires_at_ms', 'integer', (column) => column.notNull())
      .addColumn('may_have_left', 'integer', (column) => column.notNull())
      .execute();

    await db.schema
      .createTable('secrets_failing_sign_ins')
      .addColumn('ref', 'text', (column) => column.primaryKey())
      .execute();
  },
};

const KINDS = [...Object.values(SIGN_IN_KINDS), SITES_KINDS.signedIn, SITES_KINDS.removed] as const;

export const PENDING_SIGN_INS_PROJECTION: Projection<ServiceTables> = {
  name: 'pending-sign-ins',
  version: 1,
  kinds: KINDS,
  reset: async (db) => {
    await db.deleteFrom('secrets_pending_sign_ins').execute();
    await db.deleteFrom('secrets_failing_sign_ins').execute();
  },
  apply: async (db, event) => {
    const kind = KINDS.find((known) => known === event.kind);

    if (kind === undefined) {
      return;
    }

    const removeFailing = async (ref: string): Promise<void> => {
      await db.deleteFrom('secrets_failing_sign_ins').where('ref', '=', ref).execute();
    };

    await match(kind)
      .with(SIGN_IN_KINDS.asked, async () => {
        const asked = parseAskedClear(event.kind, event.clear);

        await db
          .insertInto('secrets_pending_sign_ins')
          .values({
            sign_in_id: event.subject.id,
            event_id: event.eventID,
            holder: asked.holder,
            session_id: asked.sessionID,
            state_digest: asked.stateDigest,
            expires_at_ms: asked.expiresAtMs,
            may_have_left: 0,
          })
          .execute();
      })
      .with(SIGN_IN_KINDS.sent, async () => {
        const sent = parseSentClear(event.kind, event.clear);

        await db
          .updateTable('secrets_pending_sign_ins')
          .set({ may_have_left: sent.mayHaveLeft ? 1 : 0 })
          .where('sign_in_id', '=', event.subject.id)
          .execute();
      })
      .with(SIGN_IN_KINDS.ended, async () => {
        await db
          .deleteFrom('secrets_pending_sign_ins')
          .where('sign_in_id', '=', event.subject.id)
          .execute();
      })
      .with(SIGN_IN_KINDS.troubleChanged, async () => {
        const trouble = parseTroubleClear(event.kind, event.clear);

        await removeFailing(trouble.ref);

        if (trouble.now === 'failing') {
          await db.insertInto('secrets_failing_sign_ins').values({ ref: trouble.ref }).execute();
        }
      })
      .with(SITES_KINDS.signedIn, async () => {
        await removeFailing(parseSignedInClear(event.kind, event.clear).ref);
      })
      .with(SITES_KINDS.removed, async () => {
        await removeFailing(parseRemovedClear(event.kind, event.clear).ref);
      })
      .exhaustive();
  },

  // A forget of the action that asked takes the sign-in with it, so nothing is left to finish.
  forget: async (db, event) => {
    if (event.kind === SIGN_IN_KINDS.asked) {
      await db
        .deleteFrom('secrets_pending_sign_ins')
        .where('event_id', '=', event.eventID)
        .execute();
    }
  },
};
