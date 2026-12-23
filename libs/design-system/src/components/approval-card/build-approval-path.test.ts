import { expect, test } from 'bun:test';
import { buildApprovalPath } from './build-approval-path.ts';

test.each([
  {
    height: 216,
    path: 'M22 0h305a22 22 0 0 1 22 22v116a22 22 0 0 1-22 22h-82a18 18 0 0 0-18 18v16a22 22 0 0 1-22 22h-183a22 22 0 0 1-22-22v-172a22 22 0 0 1 22-22z',
  },
  {
    height: 240,
    path: 'M22 0h305a22 22 0 0 1 22 22v140a22 22 0 0 1-22 22h-82a18 18 0 0 0-18 18v16a22 22 0 0 1-22 22h-183a22 22 0 0 1-22-22v-196a22 22 0 0 1 22-22z',
  },
])('it draws the card 349 wide and $height high', (row) => {
  expect(buildApprovalPath(349, row.height)).toBe(row.path);
});
