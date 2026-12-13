import type { LogRecord } from '@heynixie/log/records';
import { modelTranscriptOpenedCodec, modelTurnEndedCodec } from '@heynixie/models';

// A clock turn keeps its records for accounting and recovery. Only the transcript skips it.
export function collectTranscript(records: readonly LogRecord[]): LogRecord[] {
  const opening = records.findLast((record) => record.kind === modelTranscriptOpenedCodec.kind);

  if (opening === undefined) {
    return [];
  }

  const transcript: LogRecord[] = [];

  for (const record of records) {
    if (record.sequence < opening.sequence) {
      continue;
    }

    const from = record.kind === modelTurnEndedCodec.kind ? record.payload['emptyClockFrom'] : null;

    if (typeof from === 'number') {
      while ((transcript.at(-1)?.sequence ?? -1) >= from) {
        transcript.pop();
      }
    } else {
      transcript.push(record);
    }
  }

  return transcript;
}
