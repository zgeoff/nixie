import type { CodeRunInput } from '../inputs/code-run-input.ts';

export interface FileEntry {
  readonly path: string;
  readonly fileID: string;
}

// The inputs that name a file of the files service, in the order given.
export function collectFileEntries(input: Pick<CodeRunInput, 'files'>): readonly FileEntry[] {
  return (input.files ?? []).flatMap((entry) =>
    entry.fileID === undefined ? [] : [{ path: entry.path, fileID: entry.fileID }],
  );
}
