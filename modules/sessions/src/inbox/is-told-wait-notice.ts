import type { LogRecord } from '@heynixie/log/records';

// A wait notice that an earlier turn's opening told, so a batch that reaches it takes it with no
// text.
export function isToldWaitNotice(
  record: Pick<LogRecord, 'kind' | 'sequence'>,
  told: ReadonlySet<number>,
): boolean {
  return record.kind === 'spend.wait_notice' && told.has(record.sequence);
}
