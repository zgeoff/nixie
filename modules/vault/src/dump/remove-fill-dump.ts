import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { readRecords } from '@heynixie/log/records';
import { fillFailedCodec } from '../record/fill-failed-codec';
import type { VaultContext } from '../types';
import { getFillDumpFolder } from './get-fill-dump-folder';

// Deletes the page dump of a fill that failed, by the sequence of its `account.fill_failed` record,
// which names the file. A record of another kind, or one with no dump, deletes nothing. The record's
// payload stays, so a repeat after a crash finds the same name.
export async function removeFillDump(
  context: Pick<VaultContext, 'log'>,
  sequence: number,
): Promise<void> {
  const [found] = await readRecords(context.log, {
    afterSequence: sequence - 1,
    sequences: [sequence],
    limit: 1,
  });

  if (found === undefined || found.record.kind !== fillFailedCodec.kind) {
    return;
  }

  if (!fillFailedCodec.decode(found.record.payload).hasDump) {
    return;
  }

  await rm(join(getFillDumpFolder(context), `${String(sequence)}.tar.zst`), { force: true });
}
