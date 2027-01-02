import type { EventMigration } from '@heynixie/kernel';
import { ACCOUNT_KINDS } from '../accounts/accounts-projection.ts';

export const dropImportedEventID: EventMigration = {
  name: 'drop-imported-event-id',
  kinds: [ACCOUNT_KINDS.allowed],
  up: (event) => {
    const { importedEventID: _, ...clear } = event.clear;

    return { clear, payload: event.payload };
  },
};
