import { expect, test } from 'bun:test';
import { buildMockCallers } from './build-mock-callers.ts';

test('it builds the callers of a small nixie, with overrides on top', () => {
  expect(buildMockCallers({ system: [] }).system).toStrictEqual([]);
});
