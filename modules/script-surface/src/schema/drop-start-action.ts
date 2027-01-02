import type { EventMigration } from '@heynixie/kernel';
import { SCRIPT_KINDS } from '../constants.ts';

export const dropStartAction: EventMigration = {
  name: 'drop-start-action',
  kinds: [SCRIPT_KINDS.started],
  up: (event) => {
    const { actionID: _, ...clear } = event.clear;

    return { clear, payload: event.payload };
  },
};
