import type { OperationName } from '@heynixie/contract';

// Every operation whose answer a change of memory makes old.
export const MEMORY_READS = [
  'memory.recall',
  'memory.list',
  'memory.list-unused',
  'memory.notices',
  'memory.read-versions',
] as const satisfies readonly OperationName[];

// Marks a forget of many items while it goes on, so the page can tell.
export const MEMORY_FORGET_KEY = ['memory', 'forget-many'] as const;

// The most items one move takes.
export const MAX_MOVED = 200;

// the most items one mark takes
export const MAX_MARKED = 100;

// The most characters a gist and a topic take.
export const MAX_GIST_LENGTH = 80;
export const MAX_TOPIC_LENGTH = 40;

// A list of the unused holds what did not come up in this many days.
export const UNUSED_DAYS = 60;
