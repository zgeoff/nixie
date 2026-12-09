import type { LogRecord } from '@heynixie/log/records';

// every record after the last task.step_committed
export function collectSinceCommit(records: readonly LogRecord[]): LogRecord[] {
  const committed = records.findLast((record) => record.kind === 'task.step_committed');

  return records.filter(
    (record) => committed === undefined || record.sequence > committed.sequence,
  );
}
