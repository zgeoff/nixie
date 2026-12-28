import type { WriteTx } from '@heynixie/kernel';
import { PROVIDER_KINDS } from '../constants.ts';
import type { ModelsDeps, ModelsScope } from '../types.ts';
import { readConnection } from './read-connection.ts';
import { writeProviderEvent } from './write-provider-event.ts';

export interface RefusedRequest {
  readonly provider: string;

  // The log's newest place when the request's start was recorded.
  readonly startedSeq: number;
}

// Marks that a provider refused the credential it has now. A request that started before the last
// connect was refused with the old one, so it marks nothing.
export async function writeKeyRefused<Profile>(
  tx: WriteTx<ModelsScope>,
  deps: ModelsDeps<Profile>,
  refused: RefusedRequest,
): Promise<void> {
  const provider = deps.providers.find((candidate) => candidate.id === refused.provider);

  if (provider === undefined || provider.connect.kind === 'none') {
    return;
  }

  const connection = await readConnection(tx, provider, deps.credentials);

  if (
    connection.state !== 'connected' ||
    (connection.row?.connected_seq ?? 0) > refused.startedSeq
  ) {
    return;
  }

  await writeProviderEvent(tx, {
    kind: PROVIDER_KINDS.keyRefused,
    clear: { provider: provider.id, atMs: tx.nowMs },
  });
}
