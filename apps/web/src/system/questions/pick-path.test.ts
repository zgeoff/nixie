import { expect, test } from 'bun:test';
import { pickPath } from './pick-path.ts';

test.each([
  [['beds', 1, 'plant'], 'Peas'],
  [['beds', 2, 'plant'], undefined],
  [['paths'], undefined],
  [[], { beds: [{ plant: 'Beans' }, { plant: 'Peas' }] }],
])('it reads %j', (path, expected) => {
  const input = { beds: [{ plant: 'Beans' }, { plant: 'Peas' }] };

  expect(pickPath(input, path)).toStrictEqual(expected);
});
