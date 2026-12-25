import type { PrepareContext } from '@heynixie/kernel';
import type { ScreensScope } from '../types.ts';
import type { ProjectFile } from '../widgets/constants.ts';
import { readDigest } from './read-digest.ts';
import { readHeldID } from './read-held-id.ts';
import { stageCopy } from './stage-copy.ts';
import type { EditFile, ProjectParts, StagedCopy } from './types.ts';

export interface StagedFiles {
  readonly files: readonly ProjectFile[];
  readonly added: readonly StagedCopy[];
}

// Stages the bytes that the widget holds nowhere yet, and names the file of every path.
export async function stageFiles(
  context: PrepareContext<ScreensScope>,
  parts: ProjectParts,
  widgetID: string | null,
  files: readonly EditFile[],
): Promise<StagedFiles> {
  const placed: ProjectFile[] = [];
  const added: StagedCopy[] = [];

  for (const file of files) {
    if (!('data' in file)) {
      placed.push(file);
      continue;
    }

    const digest = await readDigest(context, file);
    const stored = await readHeldID(context, widgetID, digest);

    const heldID = added.find((copy) => copy.digest === digest)?.fileID ?? stored;
    let fileID = heldID;

    if (fileID === null) {
      const copy = await stageCopy(context, parts, file, digest);

      added.push(copy);

      fileID = copy.fileID;
    }

    placed.push({
      path: file.path,
      fileID,
      mediaType: file.mediaType,
      bytes: file.data.byteLength,
      digest,
      originalID: file.originalID,
    });
  }

  return { files: placed, added };
}
