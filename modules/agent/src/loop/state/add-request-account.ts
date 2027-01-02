import type { EventMigration } from '@heynixie/kernel';
import { ASK_KINDS } from '../asks/constants.ts';
import { LOOP_KINDS } from '../constants.ts';

export const addRequestAccount: EventMigration = {
  name: 'name-request-account',
  kinds: [ASK_KINDS.started, LOOP_KINDS.requestStarted],
  up: (event) => ({ clear: { account: null, ...event.clear }, payload: event.payload }),
};
