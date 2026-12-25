import { expect, test } from 'bun:test';
import { storedDefinition } from '../state/stored-definition.ts';
import { buildMockDefinition } from './build-mock-definition.ts';

test('it builds what a stored task holds, with the parts you name', () => {
  const definition = buildMockDefinition({ report: 'none' });

  expect(storedDefinition.parse(definition)).toStrictEqual(definition);
});
