import { expect, test } from 'bun:test';
import { buildMockDefinition } from './build-mock-definition.ts';
import { buildMockWholeDefinition } from './build-mock-whole-definition.ts';

test('it builds what a stored task holds with its places, and the parts you name', () => {
  expect(buildMockWholeDefinition({ report: 'none' })).toStrictEqual({
    ...buildMockDefinition({ report: 'none' }),
    places: [],
  });
});
