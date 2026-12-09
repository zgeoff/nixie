import type { LogRecord } from '@heynixie/log/records';
import { modelTurnEndedCodec } from '@heynixie/models';

// every record after the last model.turn_ended
export function collectTurnRecords(records: readonly LogRecord[]): LogRecord[] {
  const ended = records.findLast((record) => record.kind === modelTurnEndedCodec.kind);

  return records.filter((record) => ended === undefined || record.sequence > ended.sequence);
}
