import type { LogRecord } from '@heynixie/log/records';
import { modelTranscriptOpenedCodec } from '@heynixie/models';

// the newest opening and every record after it, or none when the thread has no opening
export function collectTranscript(records: readonly LogRecord[]): LogRecord[] {
  const opening = records.findLast((record) => record.kind === modelTranscriptOpenedCodec.kind);

  return opening === undefined
    ? []
    : records.filter((record) => record.sequence >= opening.sequence);
}
