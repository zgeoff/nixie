import type { LogRecord } from '@heynixie/log/records';
import { modelInputAddedCodec } from '@heynixie/models';
import { collectTranscript } from './collect-transcript';
import { collectTurnRecords } from './collect-turn-records';

// Gives every inbox input of the turn on the transcript, whether or not the step acknowledged the
// records it read. A transcript opened mid-turn carries each whole, because its recent turns hold a
// message as bounded text with no images.
export function pickCarriedInputs(records: readonly LogRecord[]): LogRecord[] {
  const turn = new Set(collectTurnRecords(records).map((record) => record.sequence));

  return collectTranscript(records).filter((record) => {
    if (
      record.kind !== modelInputAddedCodec.kind ||
      !turn.has(record.sequence) ||
      record.erasable.status !== 'readable'
    ) {
      return false;
    }

    const payload = modelInputAddedCodec.decode(record.payload);

    return payload.source === 'inbox' && (payload.read ?? []).length > 0;
  });
}
