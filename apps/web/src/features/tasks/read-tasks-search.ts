import { isOneOf } from '@zgeoff/std';
import type { TasksSearch } from './types.ts';

const STATES = ['running', 'waiting', 'paused'] as const;

// The filter from the address bar. A value the page doesn't know lists every open task.
export function readTasksSearch(search: Record<string, unknown>): TasksSearch {
  const state = search['state'];

  return typeof state === 'string' && isOneOf(state, STATES) ? { state } : {};
}
