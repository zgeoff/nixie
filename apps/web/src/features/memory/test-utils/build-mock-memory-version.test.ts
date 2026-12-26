import { expect, test } from 'bun:test';
import { buildMockMemoryVersion } from './build-mock-memory-version.ts';

test('it builds the version in use, with the overrides applied', () => {
  expect(buildMockMemoryVersion({ version: 3 })).toStrictEqual({
    version: 3,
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
  });
});
