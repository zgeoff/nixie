import { buildActKey } from '../../system/act/build-act-query.ts';

// A file's facts, cached under files.open, so a watch on that operation reads them again.
export function buildFileInfoKey(fileID: string) {
  return [...buildActKey('files.open'), { file: fileID }] as const;
}
