import { DOC_TYPE, FOLDER_TYPE, SHEET_TYPE, SLIDES_TYPE } from './constants.ts';

export const FILE_TYPES = [
  'google_doc',
  'google_sheet',
  'google_slides',
  'folder',
  'text',
  'pdf',
  'image',
  'other',
] as const;

type FileType = (typeof FILE_TYPES)[number];

const NAMED_TYPES: ReadonlyMap<string, FileType> = new Map([
  [DOC_TYPE, 'google_doc'],
  [SHEET_TYPE, 'google_sheet'],
  [SLIDES_TYPE, 'google_slides'],
  [FOLDER_TYPE, 'folder'],
  ['application/json', 'text'],
  ['application/pdf', 'pdf'],
]);

// The kind of a file, from a fixed list, so it can't carry words from outside.
export function pickFileType(mimeType: string): FileType {
  const named = NAMED_TYPES.get(mimeType);

  if (named !== undefined) {
    return named;
  }

  if (mimeType.startsWith('text/')) {
    return 'text';
  }

  return mimeType.startsWith('image/') ? 'image' : 'other';
}
