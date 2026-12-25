import { parseStored } from '@heynixie/kernel';
import type { Projection } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { CODING_KINDS } from '../constants.ts';
import { CODING_CLEARS } from '../record/coding-clears.ts';
import type { CodingTables } from '../types.ts';

const KINDS = [
  CODING_KINDS.connected,
  CODING_KINDS.disconnected,
  CODING_KINDS.keyRefused,
  CODING_KINDS.trailRead,
] as const;

// The one connected service, or no row.
export const serviceProjection: Projection<CodingTables> = {
  name: 'service',
  version: 1,
  kinds: KINDS,
  reset: async (db) => {
    await db.deleteFrom('coding_service').execute();
  },
  apply: async (db, event) => {
    const serviceID = event.subject.id;

    await match(event.kind)
      .with(CODING_KINDS.connected, async (kind) => {
        const clear = parseStored(kind, CODING_CLEARS[kind], event.clear);

        const row = {
          url: clear.url,
          origin: clear.origin,
          within_range: clear.within,
          targets: JSON.stringify(clear.targets),
          agent: clear.agent,
          principal: clear.principal,
          key_ref: clear.keyRef,
          connected_by: clear.connectedBy,
          key_refused: null,
        };

        await db
          .insertInto('coding_service')
          .values({ service_id: serviceID, cursor: null, ...row })
          .onConflict((conflict) => conflict.column('service_id').doUpdateSet(row))
          .execute();
      })
      .with(CODING_KINDS.disconnected, async () => {
        await db.deleteFrom('coding_service').where('service_id', '=', serviceID).execute();
      })
      .with(CODING_KINDS.keyRefused, async (kind) => {
        const clear = parseStored(kind, CODING_CLEARS[kind], event.clear);

        await db
          .updateTable('coding_service')
          .set({ key_refused: clear.reason })
          .where('service_id', '=', serviceID)
          .execute();
      })
      .with(CODING_KINDS.trailRead, async (kind) => {
        const clear = parseStored(kind, CODING_CLEARS[kind], event.clear);

        await db
          .updateTable('coding_service')
          .set({ cursor: clear.cursor })
          .where('service_id', '=', serviceID)
          .execute();
      })
      .otherwise(() => Promise.resolve());
  },
  forget: async (db, event) => {
    await db.deleteFrom('coding_service').where('service_id', '=', event.subject.id).execute();
  },
};
