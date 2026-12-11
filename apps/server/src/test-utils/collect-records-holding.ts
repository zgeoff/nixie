import type { LogRecord } from '@heynixie/log/records';

// The kind of each record whose payload or readable erasable fields hold the text, in log order.
// An erasable field that the read could not decrypt holds nothing here.
export function collectRecordsHolding(
  records: readonly LogRecord[],
  text: string,
): readonly string[] {
  return records
    .filter(
      (record) =>
        JSON.stringify(record.payload).includes(text) ||
        (record.erasable.status === 'readable' &&
          JSON.stringify(record.erasable.fields).includes(text)),
    )
    .map((record) => record.kind);
}
