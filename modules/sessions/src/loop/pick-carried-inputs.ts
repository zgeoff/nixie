import type { LogRecord } from '@heynixie/log/records';
import { modelInputAddedCodec } from '@heynixie/models';
import { collectTranscript } from './collect-transcript';
import { collectTurnRecords } from './collect-turn-records';

// Takes the thread's records and the inbox sequences the step still holds. Gives the turn's inbox
// inputs that an earlier step acknowledged, which a transcript opened mid-turn carries whole, as its
// recent turns hold a message as bounded text with no images.
export function pickCarriedInputs(
  records: readonly LogRecord[],
  inbox: readonly number[],
): LogRecord[] {
  const turn = new Set(collectTurnRecords(records).map((record) => record.sequence));
  const held = new Set(inbox);

  return collectTranscript(records).filter((record) => {
    if (
      record.kind !== modelInputAddedCodec.kind ||
      !turn.has(record.sequence) ||
      record.erasable.status !== 'readable'
    ) {
      return false;
    }

    const payload = modelInputAddedCodec.decode(record.payload);
    const read = payload.read ?? [];

    return payload.source === 'inbox' && read.length > 0 && read.every((item) => !held.has(item));
  });
}
