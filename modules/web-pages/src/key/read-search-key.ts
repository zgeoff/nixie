import type { WiredRead } from '@heynixie/kernel';
import type { KeptSecret, SecretHandle } from '@heynixie/secrets';

interface KeyTx {
  readonly wired: WiredRead;
}

// The one search key that nixie keeps, or null.
export async function readSearchKey(
  keys: Pick<SecretHandle, 'list'>,
  tx: KeyTx,
): Promise<KeptSecret | null> {
  const list = await keys.list(tx);

  return list.kept.at(-1) ?? null;
}
