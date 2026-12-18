import type { ReadTx } from '@heynixie/kernel';
import type { DeviceScope } from '../types.ts';

// The name a device signed in with, or null when the sealed name won't open.
export async function readDeviceName(
  tx: ReadTx<DeviceScope>,
  eventID: string,
): Promise<string | null> {
  const opened = await tx.readPayload(eventID);

  const deviceName = opened.kind === 'present' ? opened.payload['deviceName'] : null;

  return typeof deviceName === 'string' ? deviceName : null;
}
