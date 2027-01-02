import type { EventMigration } from '@heynixie/events';
import { COMPUTER_KINDS } from '../constants.ts';

export const COMPUTER_EVENT_MIGRATIONS: readonly EventMigration[] = [
  {
    name: 'add-view-action',
    kinds: [COMPUTER_KINDS.viewed],

    // An older view says no action, so it names no thread.
    up: (event) => ({ clear: { action: null, ...event.clear }, payload: event.payload }),
  },
];
