import type { MemoryVersion } from '../types.ts';

// A version of an item's history, written by you and still in use.
export function buildMockMemoryVersion(overrides: Partial<MemoryVersion> = {}): MemoryVersion {
  return {
    version: 1,
    isRemoved: false,
    atMs: 1,
    actorID: 'you',
    text: 'Waters the ferns on Mondays',
    gist: 'fern watering',
    topic: 'home/garden',
    untilMs: null,
    writtenBy: 'owner',
    threadID: null,
    model: null,
    sources: [],
    replacedBy: null,
    ...overrides,
  };
}
