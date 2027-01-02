import type { WriteTx } from '@heynixie/kernel';
import { PROVIDER_KINDS } from '../constants.ts';
import type { ModelsScope } from '../types.ts';
import type { RefusedRequest } from './write-key-refused.ts';
import { writeProviderEvent } from './write-provider-event.ts';

// Marks that a provider took the credential it refused before. A request that started before the last
// connect went with the old one, so it marks nothing.
export async function writeKeyAccepted(
  tx: WriteTx<ModelsScope>,
  answered: RefusedRequest,
): Promise<void> {
  const row = await tx.db
    .selectFrom('models_providers')
    .select(['connected_seq', 'refused_at_ms'])
    .where('provider', '=', answered.provider)
    .executeTakeFirst();

  if (row === undefined || row.refused_at_ms === null) {
    return;
  }

  if ((row.connected_seq ?? 0) > answered.startedSeq) {
    return;
  }

  await writeProviderEvent(tx, {
    kind: PROVIDER_KINDS.keyAccepted,
    clear: { provider: answered.provider },
  });
}
