import type { LogRecord } from '@heynixie/log/records';
import { surroundingsCodec } from '@heynixie/tasks/inbox';

export function isInOpeningStatus(record: LogRecord, version: number | undefined): boolean {
  return (
    record.kind === surroundingsCodec.kind &&
    version !== undefined &&
    surroundingsCodec.decode(record.payload).version <= version
  );
}
