import { parseStored } from '@heynixie/kernel';
import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { ACCOUNT_KINDS } from '../accounts/accounts-projection.ts';
import { SIGN_IN_KINDS } from '../constants.ts';
import type { ModelsTables } from '../types.ts';

const base = z.object({ connectionID: z.string(), revision: z.int(), actionID: z.string() });
const asked = base.extend({ expiresAtMs: z.int() });
const started = asked.extend({ everyMs: z.int() });

export const ATTEMPTS_PROJECTION: Projection<ModelsTables> = {
  name: 'attempts',
  version: 1,
  kinds: [...Object.values(SIGN_IN_KINDS), ACCOUNT_KINDS.activated, ACCOUNT_KINDS.retired],
  reset: async (db) => {
    await db.deleteFrom('models_attempts').execute();
  },
  apply: async (db, event) => {
    if (event.kind === ACCOUNT_KINDS.activated || event.kind === ACCOUNT_KINDS.retired) {
      await db
        .deleteFrom('models_attempts')
        .where('connection_id', '=', event.subject.id)
        .execute();

      return;
    }

    const state = match(event.kind)
      .with(SIGN_IN_KINDS.asked, (kind) => ({
        state: 'asked' as const,
        every_ms: null,
        ends_at_ms: parseStored(kind, asked, event.clear).expiresAtMs,
      }))
      .with(SIGN_IN_KINDS.started, (kind) => {
        const given = parseStored(kind, started, event.clear);

        return {
          state: 'waiting' as const,
          every_ms: given.everyMs,
          ends_at_ms: given.expiresAtMs,
        };
      })
      .otherwise(() => ({ state: 'failed' as const, every_ms: null, ends_at_ms: null }));

    const given = parseStored(event.kind, base, event.clear);

    const row = {
      subject_id: event.subject.id,
      event_id: event.eventID,
      revision: given.revision,
      action_id: given.actionID,
      ...state,
    };

    await db
      .insertInto('models_attempts')
      .values({ ...row, connection_id: given.connectionID })
      .onConflict((conflict) => conflict.column('connection_id').doUpdateSet(row))
      .execute();
  },
  forget: async (db, event) => {
    await db.deleteFrom('models_attempts').where('event_id', '=', event.eventID).execute();
  },
};
