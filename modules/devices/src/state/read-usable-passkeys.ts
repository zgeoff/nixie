import type { ReadTx } from '@heynixie/kernel';
import type { DeviceScope, PasskeyRow } from '../types.ts';
import { readLivePasskeys } from './read-live-passkeys.ts';

// The live passkeys that can answer in a browser at the address. One belongs to the address it was
// made at.
export async function readUsablePasskeys(
  tx: ReadTx<DeviceScope>,
  origin: string | null,
): Promise<readonly PasskeyRow[]> {
  const live = await readLivePasskeys(tx);

  return live.filter((passkey) => passkey.origin === origin);
}
