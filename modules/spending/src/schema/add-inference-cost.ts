import type { EventMigration } from '@heynixie/kernel';
import { SPENDING_KINDS } from '../constants.ts';

export const addInferenceCost: EventMigration = {
  name: 'record-inference-cost',
  kinds: [SPENDING_KINDS.charged, SPENDING_KINDS.requested],
  up: (event) => ({ clear: { inference: null, ...event.clear }, payload: event.payload }),
};
