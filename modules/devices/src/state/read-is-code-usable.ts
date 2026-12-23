import type { ReadTx } from '@heynixie/kernel';
import { digestCode } from '../secrets/digest-code.ts';
import type { DeviceScope } from '../types.ts';
import { readCode } from './read-code.ts';

// Whether a sign-in with the code can still succeed. One that was used counts until it lapses,
// because a retried sign-in names it again. One that only added a passkey never signs a device in.
export async function readIsCodeUsable(tx: ReadTx<DeviceScope>, code: string): Promise<boolean> {
  const row = await readCode(tx, 'code_digest', digestCode(tx, code));

  return (
    row !== undefined &&
    row.ended_at_ms === null &&
    row.expires_at_ms > tx.nowMs &&
    (row.used_by !== null || row.passkey_id === null)
  );
}
