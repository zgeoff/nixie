import type { Files } from '@heynixie/files';
import type { PrepareContext } from '@heynixie/kernel';
import { WORK_DIRECTORY } from '../constants.ts';
import type { CodeFile, CodeScope } from '../types.ts';
import { describeUnreadable } from './describe-unreadable.ts';

export interface CodeRunFileInput {
  readonly path: string;
  readonly fileID: string;
}

export type InputFiles =
  | { readonly kind: 'read'; readonly files: readonly CodeFile[] }
  | { readonly kind: 'refused'; readonly message: string };

// Each input is a file the caller may open, at its path in the work folder.
export async function readInputFiles(
  files: Pick<Files, 'readBytes'>,
  context: PrepareContext<CodeScope>,
  entries: readonly CodeRunFileInput[],
): Promise<InputFiles> {
  const read: CodeFile[] = [];

  for (const entry of entries) {
    const opened = await files.readBytes(context, entry.fileID);

    if (opened.kind !== 'read') {
      return { kind: 'refused', message: describeUnreadable(entry.fileID, opened.kind) };
    }

    read.push({ path: `${WORK_DIRECTORY}/${entry.path}`, content: opened.bytes });
  }

  return { kind: 'read', files: read };
}
