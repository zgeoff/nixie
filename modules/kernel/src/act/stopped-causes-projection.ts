import { parseStored } from '@heynixie/events';
import type { Projection } from '../core-tier/types.ts';
import type { KernelTables } from '../schema/kernel-tables.ts';
import { CAUSE_STOPPED, CAUSE_STOPPED_CLEAR } from './constants.ts';

// Each row comes from the stop's clear fields and survives a forget, so a stopped cause stays
// stopped after its subject is forgotten and after a rebuild.
export const STOPPED_CAUSES_PROJECTION: Projection<KernelTables> = {
  name: 'stopped-causes',
  version: 2,
  kinds: [CAUSE_STOPPED],
  reset: async (db) => {
    await db.deleteFrom('kernel_stopped_causes').execute();
  },
  apply: async (db, event) => {
    const clear = parseStored(CAUSE_STOPPED, CAUSE_STOPPED_CLEAR, event.clear);

    await db
      .insertInto('kernel_stopped_causes')
      .values({
        cause_type: clear.cause.type,
        cause_id: clear.cause.id,
        stopped_at_ms: clear.stoppedAtMs,
        event_id: event.eventID,
      })
      .onConflict((conflict) => conflict.columns(['cause_type', 'cause_id']).doNothing())
      .execute();
  },
  forget: () => Promise.resolve(),
};
