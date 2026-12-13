import type { LogRecord } from '@heynixie/log/records';

export function isImageUpdate(record: LogRecord): boolean {
  return (
    record.kind === 'model.input_added' &&
    (record.payload['source'] === 'images' || record.payload['source'] === 'notice')
  );
}
