import type { Projection } from '@heynixie/kernel';
import { z } from 'zod';
import type { ModelsTables } from '../types.ts';
import { SIGN_IN_KINDS } from './constants.ts';

const states = new Map([
  [SIGN_IN_KINDS.asked, 'asked'],
  [SIGN_IN_KINDS.started, 'waiting'],
  [SIGN_IN_KINDS.failed, 'failed'],
] as const);

const times = z.object({ everyMs: z.int().default(0), expiresAtMs: z.int().default(0) });

export const SIGN_IN_PROJECTION: Projection<ModelsTables> = {
  name: 'sign-in',
  version: '1',
  kinds: Object.values(SIGN_IN_KINDS),
  reset: async (db) => {
    await db.deleteFrom('models_sign_in').execute();
  },
  apply: async (db, event) => {
    await db.deleteFrom('models_sign_in').execute();

    const state = [...states].find(([kind]) => kind === event.kind)?.[1];

    // An accepted one leaves no row.
    if (state === undefined) {
      return;
    }

    const clear = times.parse(event.clear);

    await db
      .insertInto('models_sign_in')
      .values({
        state,
        subject_id: event.subject.id,
        event_id: event.eventID,
        every_ms: clear.everyMs,
        expires_at_ms: clear.expiresAtMs,
      })
      .execute();
  },
  forget: async (db, event) => {
    await db.deleteFrom('models_sign_in').where('event_id', '=', event.eventID).execute();
  },
};
