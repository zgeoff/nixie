import type { ReadTx } from '@heynixie/kernel';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import type { DeviceScope, PasskeyRow } from '../types.ts';

const storedLabel = z.object({ label: z.string().min(1) });

// The label of each passkey, in order, in one read for them all. One that can't be read is null.
export async function readPasskeyLabels(
  tx: ReadTx<DeviceScope>,
  passkeys: readonly Pick<PasskeyRow, 'added_event_id'>[],
): Promise<readonly (string | null)[]> {
  const payloads = await tx.readPayloads(passkeys.map((passkey) => passkey.added_event_id));

  return passkeys.map((passkey) => {
    const opened = payloads.get(passkey.added_event_id);

    return opened?.kind === 'present'
      ? parseStored('devices.passkey-added', storedLabel, opened.payload).label
      : null;
  });
}
