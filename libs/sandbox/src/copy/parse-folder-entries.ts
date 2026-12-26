import { FIELDS_PER_ENTRY } from './constants.ts';
import type { FolderEntry } from './types.ts';

// Splits the NUL-separated output of a folder's listing into entries.
export function parseFolderEntries(output: string): FolderEntry[] {
  const fields = output.split('\0');

  // the output ends with a NUL, which leaves one empty piece
  fields.pop();

  if (fields.length % FIELDS_PER_ENTRY !== 0) {
    throw new Error('the listing of a folder ended in the middle of an entry');
  }

  const entries: FolderEntry[] = [];

  for (let index = 0; index < fields.length; index += FIELDS_PER_ENTRY) {
    const [type = '', mode = '', bytes = '', target = '', path = ''] = fields.slice(
      index,
      index + FIELDS_PER_ENTRY,
    );

    entries.push(buildFolderEntry({ type, mode, bytes, target, path }));
  }

  return entries;
}

interface ListedFields {
  readonly type: string;
  readonly mode: string;
  readonly bytes: string;
  readonly target: string;
  readonly path: string;
}

function buildFolderEntry(fields: ListedFields): FolderEntry {
  const mode = fields.mode;
  const path = fields.path;

  if (fields.type === 'd') {
    return { kind: 'dir', mode, bytes: 0, target: '', path };
  }

  if (fields.type === 'l') {
    return { kind: 'link', mode, bytes: 0, target: fields.target, path };
  }

  return { kind: 'file', mode, bytes: Number(fields.bytes), target: '', path };
}
