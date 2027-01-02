import type { EventMigration } from '@heynixie/kernel';
import { ACCOUNT_KINDS } from '../accounts/accounts-projection.ts';

export const dropActivationAction: EventMigration = {
  name: 'drop-activation-action',
  kinds: [ACCOUNT_KINDS.activated],
  up: (event) => {
    const { actionID: _, ...clear } = event.clear;

    return { clear, payload: event.payload };
  },
};
