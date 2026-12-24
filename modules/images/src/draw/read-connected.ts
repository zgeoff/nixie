import type { ReadTx } from '@heynixie/kernel';
import type { ImageProvider, ImagesScope } from '../types.ts';

// The IDs of the providers that nixie has and holds a key for.
export async function readConnected(
  tx: Pick<ReadTx<ImagesScope>, 'db'>,
  providers: readonly ImageProvider[],
): Promise<ReadonlySet<string>> {
  const rows = await tx.db.selectFrom('images_keys').select('provider').execute();

  const kept = new Set(rows.map((row) => row.provider));

  return new Set(providers.filter((provider) => kept.has(provider.id)).map((found) => found.id));
}
