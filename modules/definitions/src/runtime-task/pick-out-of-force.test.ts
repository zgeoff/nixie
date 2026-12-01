import { expect, test } from 'bun:test';
import { pickOutOfForce } from './pick-out-of-force';

test.each([
  {
    title: 'nothing for an enabled, readable definition that is not spent',
    input: { isRemoved: false, isUnreadable: false, isEnabled: true, isSpent: false },
    expected: null,
  },
  {
    title: 'removed over every other reason',
    input: { isRemoved: true, isUnreadable: true, isEnabled: false, isSpent: true },
    expected: 'removed',
  },
  {
    title: 'unreadable over disabled and spent',
    input: { isRemoved: false, isUnreadable: true, isEnabled: false, isSpent: true },
    expected: 'unreadable',
  },
  {
    title: 'disabled over spent',
    input: { isRemoved: false, isUnreadable: false, isEnabled: false, isSpent: true },
    expected: 'disabled',
  },
  {
    title: 'spent for an enabled one-shot that has fired',
    input: { isRemoved: false, isUnreadable: false, isEnabled: true, isSpent: true },
    expected: 'spent',
  },
])('#pickOutOfForce gives $title', (row) => {
  expect(pickOutOfForce(row.input)).toStrictEqual(row.expected);
});
