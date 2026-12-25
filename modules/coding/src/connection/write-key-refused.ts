import type { WriteTx } from '@heynixie/kernel';
import { CODING_KINDS, SERVICE_SUBJECT_TYPE } from '../constants.ts';
import { readService } from '../state/read-service.ts';
import type { CodingScope, ConnectedService } from '../types.ts';

// Marks that the service refused the key, or with null that it takes it. A key that was replaced while
// the call was out keeps its own mark.
export async function writeKeyRefused(
  tx: WriteTx<CodingScope>,
  used: Pick<ConnectedService, 'keyRef' | 'connectedBy'>,
  reason: string | null,
): Promise<void> {
  const service = await readService(tx);

  if (
    service?.keyRef !== used.keyRef ||
    service.connectedBy !== used.connectedBy ||
    service.keyRefused === reason
  ) {
    return;
  }

  await tx.append({
    kind: CODING_KINDS.keyRefused,
    subject: { type: SERVICE_SUBJECT_TYPE, id: service.serviceID },
    clear: { reason },
  });
}
