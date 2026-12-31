import { isOneOf } from '@zgeoff/std';
import { MEMORY_VIEWS } from './constants.ts';
import type { MemorySearch } from './types.ts';

const views = MEMORY_VIEWS.map((entry) => entry.view);
const subjects = ['owner', 'shared', 'self'] as const;

// The memory page's search from the address bar: the words, the list or the topic it shows, and the
// item the owner opened.
export function readMemorySearch(search: Record<string, unknown>): MemorySearch {
  const query = readText(search['query']);
  const item = readText(search['item']);
  const topic = readText(search['topic']);
  const view = search['view'];
  const whose = readText(search['whose']);
  const subject = search['subject'];

  return {
    ...(query === undefined ? {} : { query }),
    ...(item === undefined ? {} : { item }),
    ...(topic === undefined ? {} : { topic }),
    ...(isOneOf(view, views) ? { view } : {}),
    ...(isOneOf(subject, subjects) ? { subject } : {}),
    ...(whose === undefined ? {} : { whose }),
  };
}

function readText(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}
