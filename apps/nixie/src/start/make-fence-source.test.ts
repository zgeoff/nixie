import { expect, test } from 'bun:test';
import { makeFenceSource } from './make-fence-source.ts';
import { systemIDs } from './system-ids.ts';

test('it gives 12 fresh hex characters on each call', () => {
  const newFence = makeFenceSource(systemIDs);
  const fences = [newFence(), newFence()];

  expect(fences).toSatisfyAll((fence: string) => /^[0-9a-f]{12}$/u.test(fence));
  expect(new Set(fences).size).toBe(2);
});
