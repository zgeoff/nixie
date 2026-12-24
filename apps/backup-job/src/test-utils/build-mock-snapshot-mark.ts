import type { SnapshotMark } from '../types.ts';

export function buildMockSnapshotMark(overrides: Partial<SnapshotMark> = {}): SnapshotMark {
  return {
    publish: 1,
    logSeq: 100,
    copyID: 'copy-1',
    lines: [{ lineID: 'first', fromSeq: 0 }],
    set: 1,
    why: 'schedule',
    takenAtMs: 1000,
    ...overrides,
  };
}
