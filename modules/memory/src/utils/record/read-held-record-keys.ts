import type { Log } from '@heynixie/log/records';
import { readRecordKeys } from '@heynixie/log/records';

const chunkSize = 500;

// The lookup runs one chunk at a time to stay inside SQLite's limit on statement parameters,
// because a start sweep passes a whole history of IDs.
export function readHeldRecordKeys(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  keyIDs: readonly string[],
): Promise<readonly string[]> {
  const chunks = Array.from({ length: Math.ceil(keyIDs.length / chunkSize) }, (_, index) =>
    keyIDs.slice(index * chunkSize, (index + 1) * chunkSize),
  );

  return chunks.reduce<Promise<readonly string[]>>(async (held, chunk) => {
    const before = await held;
    const keys = await readRecordKeys(log, chunk);

    return [...before, ...keys.keys()];
  }, Promise.resolve([]));
}
