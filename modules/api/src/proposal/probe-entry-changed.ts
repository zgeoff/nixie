import type { BodyFieldsRequest } from '@heynixie/policy/action';
import type { ProposalKindHandler } from '@heynixie/proposals';
import { entryChangeReaders } from '../utils/entry-change-readers';

// Whether any feature says the vault entry a call names changed since its proposal
export async function probeEntryChanged(
  db: Parameters<ProposalKindHandler['readBodies']>[0],
  request: BodyFieldsRequest,
): Promise<boolean> {
  for (const read of entryChangeReaders.list()) {
    const isChanged = await read(db, request);

    if (isChanged) {
      return true;
    }
  }

  return false;
}
