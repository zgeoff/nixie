import type { FeatureKit, Projection } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { REQUEST_COPIED } from '../constants.ts';
import type { LoopTables } from '../state/types.ts';
import type { LoopScope } from '../types.ts';

export function buildCopiesProjection(kit: FeatureKit<LoopScope>): Projection<LoopTables> {
  return kit.projection({
    name: 'copies',
    version: '1',
    kinds: [REQUEST_COPIED],
    reset: async (db) => {
      await db.deleteFrom('agent_copies').execute();
    },
    apply: async (db, event) => {
      const threadID = event.clear['threadID'];
      const turnID = event.clear['turnID'];
      const requestID = event.clear['requestID'];
      const fileID = event.clear['fileID'];
      const bytes = event.clear['bytes'];

      invariant(
        typeof threadID === 'string' &&
          typeof turnID === 'string' &&
          typeof requestID === 'string' &&
          typeof fileID === 'string' &&
          typeof bytes === 'number',
        'the loop wrote the copy whole',
      );

      await db
        .insertInto('agent_copies')
        .values({
          copy_id: event.subject.id,
          event_id: event.eventID,
          thread_id: threadID,
          turn_id: turnID,
          request_id: requestID,
          file_id: fileID,
          bytes,
          at_ms: event.atMs,
        })
        .execute();
    },
    forget: async (db, event) => {
      await db.deleteFrom('agent_copies').where('event_id', '=', event.eventID).execute();
    },
  });
}
