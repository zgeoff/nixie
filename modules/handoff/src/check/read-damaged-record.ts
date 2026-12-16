import type { Log } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';

// Keeps each page's key lookup well under SQLite's limit on the parameters of one query.
const pageSize = 500;

// The sequence of the first record whose key is in the key store but whose text does not decrypt
// with it, or null. A record whose key is gone reads as shredded, and the key check accounts for it.
export async function readDamagedRecord(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  afterSequence = 0,
): Promise<number | null> {
  const page = await readRecords(log, { afterSequence, limit: pageSize });

  const damaged = page.find((entry) => entry.record.erasable.status === 'unreadable');

  if (damaged !== undefined) {
    return damaged.record.sequence;
  }

  const last = page.at(-1);

  return last === undefined || page.length < pageSize
    ? null
    : readDamagedRecord(log, last.record.sequence);
}
