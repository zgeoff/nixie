import type { TranscriptRecord } from '../types.ts';

// Whether a read of the newest records, oldest first, left out some that belong with the messages the
// page shows. A read that comes back with less than its limit left out none.
export function isTranscriptShort(
  records: readonly Pick<TranscriptRecord, 'atMs'>[],
  limit: number,
  oldestMessageAtMs: number | undefined,
): boolean {
  const [oldest] = records;

  return (
    oldest !== undefined &&
    oldestMessageAtMs !== undefined &&
    records.length >= limit &&
    oldest.atMs >= oldestMessageAtMs
  );
}
