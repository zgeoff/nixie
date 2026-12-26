import type { Projection } from '../core-tier/types.ts';
import type { KernelTables } from '../schema/kernel-tables.ts';
import { CAUSE_STOPPED } from './constants.ts';
import { parseActionClear } from './parse-action-clear.ts';

// Each row comes from the stop's clear fields and survives a forget, so a stopped cause stays
// stopped after its subject is forgotten and after a rebuild.
export const STOPPED_CAUSES_PROJECTION: Projection<KernelTables> = {
  name: 'stopped-causes',
  version: 4,
  kinds: [CAUSE_STOPPED],
  reset: async (db) => {
    await db.deleteFrom('kernel_stopped_causes').execute();
  },
  apply: async (db, event) => {
    const clear = parseActionClear(CAUSE_STOPPED, event.clear);

    // The newest stop counts, so one that comes after "Send it again" still ends the work.
    await db
      .insertInto('kernel_stopped_causes')
      .values({
        cause_type: clear.cause.type,
        cause_id: clear.cause.id,
        stopped_at_ms: clear.stoppedAtMs,
        event_id: event.eventID,
      })
      .onConflict((conflict) =>
        conflict.columns(['cause_type', 'cause_id']).doUpdateSet((eb) => ({
          stopped_at_ms: eb.fn('max', [
            'kernel_stopped_causes.stopped_at_ms',
            'excluded.stopped_at_ms',
          ]),
          event_id: eb.ref('excluded.event_id'),
        })),
      )
      .execute();
  },
  forget: () => Promise.resolve(),
};
