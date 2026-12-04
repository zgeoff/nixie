import type { Log } from '@heynixie/log/records';
import type { BodyFieldsRequest } from '@heynixie/policy/action';
import { entryChangeReaders } from '../utils/entry-change-readers';

// Whether any feature says the vault entry a call names changed since its proposal
export async function probeEntryChanged(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  request: BodyFieldsRequest,
): Promise<boolean> {
  for (const read of entryChangeReaders.list()) {
    const isChanged = await read(log, request);

    if (isChanged) {
      return true;
    }
  }

  return false;
}
