import type { OperationName } from '@heynixie/contract';

// Every operation whose answer a change of memory makes old.
export const MEMORY_READS = [
  'memory.recall',
  'memory.list',
  'memory.list-unused',
  'memory.notices',
  'memory.read-versions',
] as const satisfies readonly OperationName[];

// The most items one move and one forget take.
export const MAX_MOVED = 200;
export const MAX_FORGOTTEN = 100;

// A list of the unused holds what did not come up in this many days.
export const UNUSED_DAYS = 60;
