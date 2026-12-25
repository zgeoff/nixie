import { parseStored } from '@heynixie/kernel';
import type { Projection } from '@heynixie/kernel';
import { z } from 'zod';
import { CLIENT_KINDS, SIGN_IN_KINDS } from '../constants.ts';
import type { GoogleTables } from '../types.ts';

const setClear = z.object({ secretRef: z.string().min(1) });

const begunClear = z.object({
  signIn: z.string().min(1),
  actionID: z.string().min(1),
  expiresAtMs: z.int(),
});

const endedClear = z.object({ signIn: z.string().min(1) });

// The client that you set, and the sign-ins that you may still finish.
export const clientProjection: Projection<GoogleTables> = {
  name: 'client',
  version: 1,
  kinds: [...Object.values(CLIENT_KINDS), ...Object.values(SIGN_IN_KINDS)],
  reset: async (db) => {
    await db.deleteFrom('google_clients').execute();
    await db.deleteFrom('google_sign_ins').execute();
  },
  apply: async (db, event) => {
    if (event.kind === CLIENT_KINDS.set) {
      const latest = {
        event_id: event.eventID,
        secret_ref: parseStored(event.kind, setClear, event.clear).secretRef,
      };

      await db
        .insertInto('google_clients')
        .values({ ...latest, subject_id: event.subject.id })
        .onConflict((conflict) => conflict.column('subject_id').doUpdateSet(latest))
        .execute();

      return;
    }

    if (event.kind === CLIENT_KINDS.removed) {
      await db.deleteFrom('google_clients').where('subject_id', '=', event.subject.id).execute();

      return;
    }

    if (event.kind === SIGN_IN_KINDS.begun) {
      const begun = parseStored(event.kind, begunClear, event.clear);

      await db
        .insertInto('google_sign_ins')
        .values({
          sign_in: begun.signIn,
          action_id: begun.actionID,
          expires_at_ms: begun.expiresAtMs,
        })
        .execute();

      return;
    }

    await removeSignIn(db, parseStored(event.kind, endedClear, event.clear).signIn);
  },

  // Nothing forgets a client: you remove it. A forgotten account ended its sign-in long before.
  forget: async (db, event) => {
    if (event.kind === SIGN_IN_KINDS.signedIn) {
      await removeSignIn(db, parseStored(event.kind, endedClear, event.clear).signIn);
    }
  },
};

async function removeSignIn(
  db: Parameters<Projection<GoogleTables>['forget']>[0],
  signIn: string,
): Promise<void> {
  await db.deleteFrom('google_sign_ins').where('sign_in', '=', signIn).execute();
}
