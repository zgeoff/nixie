import type { LogRecord } from '@heynixie/log/records';
import { modelRequestStartedCodec, modelTranscriptOpenedCodec } from '@heynixie/models';

// Takes the thread's records in sequence order, and gives the sequence of the newest opening when
// no request followed it, or null.
export function pickUnsentOpening(records: readonly LogRecord[]): number | null {
  const opening = records.findLast((record) => record.kind === modelTranscriptOpenedCodec.kind);

  if (opening === undefined) {
    return null;
  }

  const isSent = records.some(
    (record) => record.kind === modelRequestStartedCodec.kind && record.sequence > opening.sequence,
  );

  return isSent ? null : opening.sequence;
}
