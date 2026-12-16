import type { Log } from '@heynixie/log/records';
import { readRecordStatuses } from '../record/read-record-statuses';

const pageSize = 500;

// The sequence of the first record whose key is in the key store but whose text does not decrypt
// with it, or null. A record whose key is gone reads as shredded, and the key check accounts for it.
export async function readDamagedRecord(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  afterSequence = 0,
): Promise<number | null> {
  const page = await readRecordStatuses(log, { afterSequence, limit: pageSize });

  const damaged = page.find((record) => record.status === 'unreadable');

  if (damaged !== undefined) {
    return damaged.sequence;
  }

  const last = page.at(-1);

  return last === undefined || page.length < pageSize
    ? null
    : readDamagedRecord(log, last.sequence);
}
