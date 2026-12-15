import type { LogRecord as ContractRecord } from '@heynixie/contract';
import { clipRecordPayloads } from '@heynixie/contract';
import type { LogRecord } from '@heynixie/log/records';
import { readAllRemovedSequences } from '@heynixie/memory';
import invariant from 'tiny-invariant';
import type { RecordLookups } from '../contract/to-contract-record';
import { toContractRecord } from '../contract/to-contract-record';
import { readRecordLookups } from '../record/read-record-lookups';
import type { APIContext } from '../types';

// One read of every removed sequence serves a replay of many removed records. A shredded record the
// read missed, because its forget started after the read, reads it again.
export interface RemovedSequences {
  held: ReadonlySet<number> | null;
}

export interface VisibleOptions extends Pick<RecordLookups, 'proposals'> {
  readonly removed: RemovedSequences;
  readonly clipPayloads: boolean | undefined;
}

export async function readVisibleRecord(
  context: APIContext,
  record: LogRecord,
  options: VisibleOptions,
): Promise<ContractRecord> {
  const removed = options.removed;

  if (
    record.erasable.status === 'shredded' &&
    (removed.held === null || !removed.held.has(record.sequence))
  ) {
    removed.held = await readAllRemovedSequences(context.log.writer.db);
  }

  const lookups = await readRecordLookups(context, [record], {
    proposals: options.proposals,
    ...(removed.held === null ? {} : { removedSequences: removed.held }),
  });

  const visible = toContractRecord(record, lookups);

  invariant(visible);

  return options.clipPayloads === true ? clipRecordPayloads(visible) : visible;
}
