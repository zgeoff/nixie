import type { LogRecord } from '@heynixie/log/records';
import { modelRequestStartedCodec } from '@heynixie/models';

// true for a model.request_started whose purpose is a turn's, and not a compaction's
export function isTurnRequest(record: LogRecord): boolean {
  return (
    record.kind === modelRequestStartedCodec.kind &&
    modelRequestStartedCodec.decode(record.payload).purpose === 'turn'
  );
}
