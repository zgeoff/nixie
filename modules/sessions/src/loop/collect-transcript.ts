import type { LogRecord } from '@heynixie/log/records';
import { modelTranscriptOpenedCodec, modelTurnEndedCodec } from '@heynixie/models';
import { isImageUpdate } from './is-image-update';

// A clock turn keeps its records for accounting and recovery. Only the transcript skips it.
export function collectTranscript(records: readonly LogRecord[]): LogRecord[] {
  const opening = records.findLast((record) => record.kind === modelTranscriptOpenedCodec.kind);

  if (opening === undefined) {
    return [];
  }

  const transcript: LogRecord[] = [];
  let omitFrom = Number.POSITIVE_INFINITY;

  for (const record of records.toReversed()) {
    if (record.sequence < opening.sequence) {
      break;
    }

    const from = record.kind === modelTurnEndedCodec.kind ? record.payload['emptyClockFrom'] : null;

    if (typeof from === 'number') {
      omitFrom = from;
    } else if (record.sequence < omitFrom || isImageUpdate(record)) {
      transcript.push(record);
    }
  }

  return transcript.toReversed();
}
