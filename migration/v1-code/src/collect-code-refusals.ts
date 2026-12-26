import type { Refusal } from '@heynixie/v1-import/extension';
import type { V1CodeSource } from './types.ts';

// What makes v1's code tables unimportable: a row whose record is gone, a send of a file v1 has
// no row for, or one record behind both a run and a send. Each refusal says how to get past it.
export function collectCodeRefusals(source: V1CodeSource): readonly Refusal[] {
  const refusals: Refusal[] = [];

  const fileIDs = new Set(source.files.map((file) => file.fileID));

  for (const file of source.files) {
    const record = source.records.get(file.sequence);

    if (record === undefined || record.thread !== file.thread) {
      refusals.push({
        code: 'code-file-record-missing',
        detail: `the v1 code file ${file.fileID} points at record ${String(file.sequence)} on thread ${file.thread}, which the v1 data doesn't hold; restore the v1 data from a backup taken by v1, and import again`,
      });
    }
  }

  for (const send of source.sends) {
    if (!fileIDs.has(send.fileID) || !source.records.has(send.sequence)) {
      refusals.push({
        code: 'code-send-unknown',
        detail: `the v1 send at record ${String(send.sequence)} names the file ${send.fileID} or a record that the v1 data doesn't hold; restore the v1 data from a backup taken by v1, and import again`,
      });
    }
  }

  const runRecords = new Set(source.files.map((file) => file.sequence));

  for (const send of source.sends) {
    if (runRecords.has(send.sequence)) {
      refusals.push({
        code: 'code-record-shared',
        detail: `the v1 record ${String(send.sequence)} holds both a run's files and a send, so forgetting either would erase the other's record; show this case to the owner before importing`,
      });
    }
  }

  return refusals;
}
