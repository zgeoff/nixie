import { parseStored } from '@heynixie/kernel';
import type { FeatureKit, Projection } from '@heynixie/kernel';
import { z } from 'zod';
import { ASK_KINDS } from '../asks/constants.ts';
import type { LoopScope } from '../types.ts';
import { requestAccount } from './to-request-account.ts';
import type { LoopTables } from './types.ts';

const STARTED = z.object({
  account: requestAccount,
  feature: z.string(),
  role: z.string(),
  requestID: z.string(),
  provider: z.string(),
  model: z.string(),
});

const ENDED = z.object({ requestID: z.string() });

// Holds a row for each ask from its start to its end.
export function buildAsksProjection(kit: FeatureKit<LoopScope>): Projection<LoopTables> {
  return kit.projection({
    name: 'asks',
    version: 2,
    kinds: Object.values(ASK_KINDS),
    reset: async (db) => {
      await db.deleteFrom('agent_asks').execute();
    },
    apply: async (db, event) => {
      if (event.kind === ASK_KINDS.ended) {
        const ended = parseStored(event.kind, ENDED, event.clear);

        await db.deleteFrom('agent_asks').where('request_id', '=', ended.requestID).execute();

        return;
      }

      const started = parseStored(event.kind, STARTED, event.clear);

      await db
        .insertInto('agent_asks')
        .values({
          request_id: started.requestID,
          feature: started.feature,
          role: started.role,
          provider: started.provider,
          model: started.model,
          connection_id: started.account?.connectionID ?? null,
          grant_id: started.account?.grantID ?? null,
          account_purpose: started.account?.accountPurpose ?? null,
          price_basis: started.account?.priceBasis ?? null,
          started_at_ms: event.atMs,
          started_seq: event.seq,
        })
        .execute();
    },

    // An ask's events hold no words, so nothing of them is forgotten.
    forget: () => Promise.resolve(),
  });
}
