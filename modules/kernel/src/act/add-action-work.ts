import type { EventMigration } from '../core-tier/types.ts';
import { ANSWER_HELD } from '../holds/constants.ts';
import { ACTION_STARTED } from './constants.ts';

export const ADD_ACTION_WORK: EventMigration = {
  name: 'add-action-work',
  kinds: [ACTION_STARTED, ANSWER_HELD],
  up: (event) => ({ clear: { work: null, ...event.clear }, payload: event.payload }),
};
