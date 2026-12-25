import { basename } from 'node:path/posix';
import type { PrepareContext } from '@heynixie/kernel';
import type { ScreensScope } from '../types.ts';
import type { NewFile, ProjectParts, StagedCopy } from './types.ts';

// Stores the bytes until the write that keeps them.
export async function stageCopy(
  context: PrepareContext<ScreensScope>,
  parts: ProjectParts,
  file: NewFile,
  digest: string,
): Promise<StagedCopy> {
  const staged = await parts.files.stage(
    { name: basename(file.path), mediaType: file.mediaType, bytes: file.data },
    context,
  );

  return {
    fileID: staged.staged,
    digest,
    bytes: file.data.byteLength,
    originalID: file.originalID,
    changedID: file.changedID ?? null,
  };
}
