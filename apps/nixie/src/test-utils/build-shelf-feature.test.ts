import { expect, test } from 'bun:test';
import { buildShelfFeature } from './build-shelf-feature.ts';

test('it offers one operation, which locks a password', () => {
  const shelf = buildShelfFeature();

  expect({
    name: shelf.feature.name,
    operations: Object.keys(shelf.feature.operations),
  }).toStrictEqual({ name: 'shelf', operations: ['shelf.lock'] });
});
