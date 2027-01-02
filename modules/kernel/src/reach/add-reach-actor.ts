import type { EventMigration } from '../core-tier/types.ts';
import { REACH_RULED } from './constants.ts';

export const ADD_REACH_ACTOR: EventMigration = {
  name: 'add-reach-actor',
  kinds: [REACH_RULED],
  up: (event) => ({
    clear: event.clear,
    payload: event.payload === null ? null : { actorID: null, ...event.payload },
  }),
};
