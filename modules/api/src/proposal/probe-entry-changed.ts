import type { BodyFieldsRequest } from '@heynixie/policy/action';
import type { ProposalKindHandler } from '@heynixie/proposals';
import type { EntryChangeReader } from '../types';

// Whether any feature says the vault entry a call names changed since its proposal
export async function probeEntryChanged(
  db: Parameters<ProposalKindHandler['readBodies']>[0],
  request: BodyFieldsRequest,
  readers: readonly EntryChangeReader[],
): Promise<boolean> {
  for (const read of readers) {
    const isChanged = await read(db, request);

    if (isChanged) {
      return true;
    }
  }

  return false;
}
