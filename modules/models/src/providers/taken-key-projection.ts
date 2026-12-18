import type { Projection } from '@heynixie/kernel';
import type { ModelsTables } from '../types.ts';
import { KEY_TAKEN, keyTakenClear } from './take-key.ts';

export const TAKEN_KEY_PROJECTION: Projection<ModelsTables> = {
  name: 'taken-key',
  version: '1',
  kinds: [KEY_TAKEN],
  reset: async (db) => {
    await db.deleteFrom('models_taken_key').execute();
  },
  apply: async (db, event) => {
    const taken = keyTakenClear.parse(event.clear);

    await db.deleteFrom('models_taken_key').where('provider', '=', taken.provider).execute();
    await db.insertInto('models_taken_key').values(taken).execute();
  },
  forget: () => Promise.resolve(),
};
