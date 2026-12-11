import type { LogRecord } from '@heynixie/log/records';
import { modelRequestStartedCodec } from '@heynixie/models';

// the sequences of the compaction requests among the records
export function collectCompactionRequests(records: readonly LogRecord[]): Set<number> {
  return new Set(
    records
      .filter(
        (record) =>
          record.kind === modelRequestStartedCodec.kind &&
          modelRequestStartedCodec.decode(record.payload).purpose === 'compaction',
      )
      .map((record) => record.sequence),
  );
}
