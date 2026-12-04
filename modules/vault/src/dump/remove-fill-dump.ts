import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { readRecords } from '@heynixie/log/records';
import { fillFailedCodec } from '../record/fill-failed-codec';
import type { VaultContext } from '../types';
import { getFillDumpFolder } from './get-fill-dump-folder';
import { isDumpName } from './is-dump-name';

// Deletes the page dump of a fill that failed, by the sequence of its `account.fill_failed` record.
// A record of another kind, or one with no dump, deletes nothing. The record's payload stays, so a
// repeat after a crash finds the same name.
export async function removeFillDump(context: VaultContext, sequence: number): Promise<void> {
  const [found] = await readRecords(context.log, {
    afterSequence: sequence - 1,
    sequences: [sequence],
    limit: 1,
  });

  if (found === undefined || found.record.kind !== fillFailedCodec.kind) {
    return;
  }

  const failed = fillFailedCodec.decode(found.record.payload);

  if (failed.dump === null || !isDumpName(failed.dump)) {
    return;
  }

  await rm(join(getFillDumpFolder(context), failed.dump), { force: true });
}
