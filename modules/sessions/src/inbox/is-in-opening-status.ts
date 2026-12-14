import type { LogRecord } from '@heynixie/log/records';
import { surroundingsCodec } from '@heynixie/tasks/inbox';

export function isInOpeningStatus(
  record: LogRecord,
  version: number | string | undefined,
): boolean {
  return (
    record.kind === surroundingsCodec.kind &&
    typeof version === 'number' &&
    surroundingsCodec.decode(record.payload).version <= version
  );
}
