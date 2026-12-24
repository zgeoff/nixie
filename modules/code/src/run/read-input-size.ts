import type { Files } from '@heynixie/files';
import type { PrepareContext } from '@heynixie/kernel';
import type { CodeScope } from '../types.ts';
import { describeUnreadable } from './describe-unreadable.ts';
import type { CodeRunFileInput } from './read-input-files.ts';

export type InputSize =
  | { readonly kind: 'measured'; readonly bytes: number }
  | { readonly kind: 'refused'; readonly message: string };

// The inputs' total size from each file's facts, read before any of their bytes, so a batch past
// the limit is refused without loading it.
export async function readInputSize(
  files: Pick<Files, 'readInfo'>,
  context: PrepareContext<CodeScope>,
  entries: readonly CodeRunFileInput[],
): Promise<InputSize> {
  let bytes = 0;

  for (const entry of entries) {
    const info = await files.readInfo(context, entry.fileID);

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
