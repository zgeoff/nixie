import type { FilesSearch } from './types.ts';

// The filter from the address bar. A value the page doesn't know lists every file.
export function readFilesSearch(search: Record<string, unknown>): FilesSearch {
  const kind = search['kind'];

  return kind === 'image' || kind === 'other' ? { kind } : {};
}
