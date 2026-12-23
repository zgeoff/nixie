import { expect, test } from 'bun:test';
import { buildExampleMemories } from './build-example-memories.ts';

test.each([5, 512, 2000, 20_000] as const)('it knows %p things', (size) => {
  const known = buildExampleMemories(size).filter((memory) => !memory.isPutAway);

  expect(known).toHaveLength(size);
});
