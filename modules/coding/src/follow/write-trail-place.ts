import type { WriteTx } from '@heynixie/kernel';
import { CODING_KINDS, SERVICE_SUBJECT_TYPE } from '../constants.ts';
import type { CodingScope } from '../types.ts';

// Saves the place in the service's trail that nixie read up to.
export async function writeTrailPlace(
  tx: WriteTx<CodingScope>,
  serviceID: string,
  cursor: string,
): Promise<void> {
  await tx.append({
    kind: CODING_KINDS.trailRead,
    subject: { type: SERVICE_SUBJECT_TYPE, id: serviceID },
    clear: { cursor, routine: true },
  });
}
