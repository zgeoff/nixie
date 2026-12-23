import { buildOperationKey } from '../../system/act/build-operation-query.ts';

// A file's facts, cached under files.open, so a watch on that operation reads them again.
export function buildFileInfoKey(fileID: string) {
  return [...buildOperationKey('files.open'), { file: fileID }] as const;
}
