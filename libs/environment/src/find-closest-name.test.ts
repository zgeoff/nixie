import { expect, test } from 'bun:test';
import { findClosestName } from './find-closest-name.ts';

test.each([
  ['a letter left out', 'EGRES_DENY', 'EGRESS_DENY'],
  ['a letter too many', 'EGRESSS_DENY', 'EGRESS_DENY'],
  ['two letters swapped', 'EGRESS_DNEY', 'EGRESS_DENY'],
  ['one of two close names, the closer', 'FILE_DIRS', 'FILE_DIR'],
])('it finds the name meant by one with %s', (_name, written, meant) => {
  expect(findClosestName(written, ['FILES_DIR', 'EGRESS_DENY', 'FILE_DIR', 'PORT'])).toBe(meant);
});

test.each([
  ['shares too little with any', 'GARDEN_GATE'],
  ['is short and half different', 'HOST'],
])('it finds no name for one that %s', (_name, written) => {
  expect(findClosestName(written, ['EGRESS_DENY', 'PORT'])).toBeNull();
});
