export { MEMORY_ASSISTANT_REACH, MEMORY_ITEM_TYPE } from './constants.ts';
export { makeMemoryContext } from './context/make-memory-context.ts';
export type { MemoryContextOptions } from './context/make-memory-context.ts';
export type { MemoryContextBlock } from './context/collect-context-blocks.ts';
export { buildMemoryImport } from './import/build-memory-import.ts';
export type { MemoryImportItem, MemoryImportVersion } from './import/build-memory-import.ts';
export { memory } from './memory.ts';
export { MEMORY_PHRASES_OWNER, MEMORY_SEARCH_OWNER } from './search/memory-search-owner.ts';

export type {
  MemoryChange,
  MemoryOptions,
  MemorySearch,
  MemorySubject,
  Provenance,
  RecalledItem,
  UndoState,
} from './types.ts';
