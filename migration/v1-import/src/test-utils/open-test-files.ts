import { createFolderStorage } from '@heynixie/files';
import { openNodeFolder } from '@heynixie/store-sqlite';
import type { ImportOptions } from '../run/types.ts';

// The storage over the import's own files folder, as a distribution opens it.
export function openTestFiles(options: Pick<ImportOptions, 'filesDir'>) {
  return {
    kind: 'opened' as const,
    storage: createFolderStorage(openNodeFolder(options.filesDir)),
  };
}
