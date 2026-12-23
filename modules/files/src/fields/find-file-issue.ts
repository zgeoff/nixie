import type { DamagedFile, FileInfo } from '../types.ts';
import type { FileField } from './collect-file-fields.ts';

// Why the file doesn't fit its field, or null.
export function findFileIssue(
  field: Pick<FileField, 'mediaTypes' | 'maxBytes'>,
  info: Pick<FileInfo, 'mediaType' | 'bytes'> | DamagedFile | null,
): string | null {
  if (info === null) {
    return 'no file you can open has this ID; check the ID, or ask for the file to be uploaded again';
  }

  if ('kind' in info) {
    return "the record of this file is damaged, so nixie can't open it; ask for the file to be sent again";
  }

  if (field.mediaTypes !== null && !field.mediaTypes.some((type) => isOfType(info, type))) {
    return `the file is ${info.mediaType}; give ${field.mediaTypes.join(' or ')}`;
  }

  return field.maxBytes !== null && info.bytes > field.maxBytes
    ? `the file is ${String(info.bytes)} bytes, over the limit of ${String(field.maxBytes)}`
    : null;
}

function isOfType(info: Pick<FileInfo, 'mediaType'>, type: string): boolean {
  return type.endsWith('/*')
    ? info.mediaType.startsWith(type.slice(0, -1))
    : info.mediaType === type;
}
