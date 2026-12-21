import { expect, test } from 'bun:test';
import { buildExcludedNames } from './build-excluded-names.ts';

test.each([
  { ownerName: 'Robin', excluded: ['Robin'] },
  { ownerName: null, excluded: [] },
])('it leaves out of each search query the owner name $ownerName', (row) => {
  expect(buildExcludedNames(row.ownerName)).toStrictEqual(row.excluded);
});
