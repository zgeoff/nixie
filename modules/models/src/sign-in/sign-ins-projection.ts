import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { LEGACY_SIGN_IN_KINDS, PROVIDER_KINDS } from '../constants.ts';
import type { ModelsTables, SignInRow } from '../types.ts';
import { parseSignInClear } from './parse-sign-in-clear.ts';

// A row lives as long as the words its event seals. A forget of the action that asked leaves both, so
// the sign-in goes on.
export const SIGN_INS_PROJECTION: Projection<ModelsTables> = {
  name: 'sign-ins',
  version: 1,
  kinds: [
    ...Object.values(LEGACY_SIGN_IN_KINDS),
    PROVIDER_KINDS.connected,
    PROVIDER_KINDS.disconnected,
  ],
  reset: async (db) => {
    await db.deleteFrom('models_sign_ins').execute();
  },
  apply: async (db, event) => {
    const parsed = parseSignInClear(event.kind, event.clear);

    await db.deleteFrom('models_sign_ins').where('provider', '=', parsed.clear.provider).execute();

    const state = match(parsed)
      .returnType<Pick<SignInRow, 'action_id' | 'state' | 'every_ms' | 'ends_at_ms'> | null>()
      .with({ kind: LEGACY_SIGN_IN_KINDS.asked }, (named) => ({
        action_id: named.clear.actionID,
        state: 'asked',
        every_ms: null,
        ends_at_ms: named.clear.expiresAtMs,
      }))
      .with({ kind: LEGACY_SIGN_IN_KINDS.started }, (named) => ({
        action_id: named.clear.actionID,
        state: 'waiting',
        every_ms: named.clear.everyMs,
        ends_at_ms: named.clear.expiresAtMs,
      }))
      .with({ kind: LEGACY_SIGN_IN_KINDS.failed }, (named) => ({
        action_id: named.clear.actionID,
        state: 'failed',
        every_ms: null,
        ends_at_ms: null,
      }))
      .with({ kind: 'settled' }, () => null)
      .exhaustive();

    if (state !== null) {
      await db
        .insertInto('models_sign_ins')
        .values({
          provider: parsed.clear.provider,
          subject_id: event.subject.id,
          event_id: event.eventID,
          ...state,
        })
        .execute();
    }
  },
  forget: async (db, event) => {
    await db.deleteFrom('models_sign_ins').where('event_id', '=', event.eventID).execute();
  },
};
