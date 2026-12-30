import type { MemoryIndex } from './build-index.ts';

// Whether the index has neither a topic to show nor one to count as left out.
export function isIndexEmpty(index: MemoryIndex): boolean {
  return index.topics.length === 0 && index.leftOut.topics === 0;
}
