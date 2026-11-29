import { expect, test } from 'bun:test';
import { pickOutOfForce } from './pick-out-of-force';

test.each([
  [
    'removed',
    { removedBy: 'k3v9qa2m7d', isUnreadable: false, enabled: true, isSpent: false },
    { reason: 'removed', changeID: 'k3v9qa2m7d' },
  ],
  [
    'removed',
    { removedBy: 'k3v9qa2m7d', isUnreadable: false, enabled: undefined, isSpent: false },
    { reason: 'removed', changeID: 'k3v9qa2m7d' },
  ],
  [
    'unreadable',
    { removedBy: null, isUnreadable: true, enabled: undefined, isSpent: false },
    { reason: 'unreadable' },
  ],
  [
    'unreadable',
    { removedBy: null, isUnreadable: false, enabled: undefined, isSpent: false },
    { reason: 'unreadable' },
  ],
  [
    'disabled',
    { removedBy: null, isUnreadable: false, enabled: false, isSpent: false },
    { reason: 'disabled' },
  ],
  [
    'spent',
    { removedBy: null, isUnreadable: false, enabled: true, isSpent: true },
    { reason: 'spent' },
  ],
] as const)('#pickOutOfForce gives %s as the reason for %o', (_reason, input, expected) => {
  expect(pickOutOfForce(input)).toStrictEqual(expected);
});

test('#pickOutOfForce gives no reason for an enabled, readable definition that is not spent', () => {
  expect(
    pickOutOfForce({ removedBy: null, isUnreadable: false, enabled: true, isSpent: false }),
  ).toBeNull();
});
