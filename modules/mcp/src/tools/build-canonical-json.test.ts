import { expect, test } from 'bun:test';
import { buildCanonicalJSON } from './build-canonical-json.ts';

test('it writes the keys of every object in one order, and keeps the order of a list', () => {
  expect(buildCanonicalJSON({ row: [{ tree: null, name: 'x"y' }, 2, 1], bed: true })).toBe(
    String.raw`{"bed":true,"row":[{"name":"x\"y","tree":null},2,1]}`,
  );
});
