import type { ReadTx } from '@heynixie/kernel';
import { parseSites } from '@heynixie/secrets';
import { REFUSAL_STANDS_MS } from '../constants.ts';
import type { ModelsScope } from '../types.ts';

export async function readGrantSites(
  tx: ReadTx<ModelsScope>,
  ref: string,
  grantID: string,
  binding: string,
) {
  const grant = await tx.db
    .selectFrom('models_grants as g')
    .innerJoin('models_connections as c', 'c.connection_id', 'g.connection_id')
    .select(['g.event_id', 'c.last_day', 'c.refused_at_ms'])
    .where('g.grant_id', '=', grantID)
    .where('g.purpose', '=', binding)
    .where('c.ref', '=', ref)
    .where('c.retired', '=', 0)
    .executeTakeFirst();

  if (
    grant === undefined ||
    (grant.refused_at_ms !== null && tx.nowMs - grant.refused_at_ms < REFUSAL_STANDS_MS) ||
    (grant.last_day !== null && grant.last_day < new Date(tx.nowMs).toISOString().slice(0, 10))
  ) {
    return null;
  }

  const words = await tx.readPayload(grant.event_id);

  return words.kind === 'present' ? parseSites(words.payload['sites']) : null;
}
