import type { OperationName } from '@heynixie/contract';

// Every operation whose answer a change of memory makes old.
export const MEMORY_READS = [
  'memory.recall',
  'memory.list',
  'memory.list-unused',
  'memory.notices',
  'memory.read-versions',
] as const satisfies readonly OperationName[];

// A list of the unused holds what did not come up in this many days.
export const UNUSED_DAYS = 60;
