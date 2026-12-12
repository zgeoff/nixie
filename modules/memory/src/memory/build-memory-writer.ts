import type { MemoryNotice, StoreParts } from '../types';
import type { MemoryWrites } from '../write/types';
import { buildMemoryWrites } from './build-memory-writes';
import { readMemoryNotices } from './read-memory-notices';

export interface MemoryWriter {
  readonly writes: MemoryWrites;
  readonly readNotices: (thread: string) => Promise<readonly MemoryNotice[]>;
}

export function buildMemoryWriter(parts: StoreParts): MemoryWriter {
  return {
    writes: buildMemoryWrites(parts),
    readNotices: (thread) => readMemoryNotices(parts, thread),
  };
}
