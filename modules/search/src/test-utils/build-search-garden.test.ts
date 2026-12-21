import { expect, test } from 'bun:test';
import { buildSearchGarden } from './build-search-garden.ts';

test('it builds a garden feature with a notes use and a labels use', () => {
  const garden = buildSearchGarden();

  expect({
    name: garden.feature.name,
    uses: Object.keys(garden.uses),
  }).toStrictEqual({ name: 'garden', uses: ['notes', 'labels'] });
});
