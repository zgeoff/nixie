import type { FileAskerTx, FileReader, Files } from '@heynixie/files';
import type { CodeScope } from '../types.ts';
import type { FileEntry } from './collect-file-entries.ts';
import { describeUnreadable } from './describe-unreadable.ts';

export type InputSize =
  | { readonly kind: 'measured'; readonly bytes: number }
  | { readonly kind: 'refused'; readonly message: string };

// The files' total size from each file's facts, read before any of their bytes, so a batch past
// the limit is refused without loading it.
export async function readInputSize(
  files: Pick<Files, 'readInfo'>,
  from: FileReader<CodeScope> | FileAskerTx,
  entries: readonly FileEntry[],
): Promise<InputSize> {
  let bytes = 0;

  for (const entry of entries) {
    const info = await files.readInfo(from, entry.fileID);

    if (info === null || 'kind' in info) {
      return {
        kind: 'refused',
        message: describeUnreadable(entry.fileID, info?.kind ?? 'missing'),
      };
    }

    bytes += info.bytes;
  }

  return { kind: 'measured', bytes };
}
