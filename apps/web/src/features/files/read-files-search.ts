import { isOneOf } from '@zgeoff/std';
import type { FilesSearch } from './types.ts';

const KINDS = ['image', 'other'] as const;

// The filter from the address bar. A value the page doesn't know lists every file.
export function readFilesSearch(search: Record<string, unknown>): FilesSearch {
  const kind = search['kind'];

  return typeof kind === 'string' && isOneOf(kind, KINDS) ? { kind } : {};
}
