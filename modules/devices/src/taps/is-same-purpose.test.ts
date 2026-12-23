import { expect, test } from 'bun:test';
import { isSamePurpose } from './is-same-purpose.ts';

test.each([
  {
    title: 'the same act',
    given: { kind: 'act', operation: 'garden.sow', inputDigest: 'd-1' },
    isSame: true,
  },
  {
    title: 'another input',
    given: { kind: 'act', operation: 'garden.sow', inputDigest: 'd-2' },
    isSame: false,
  },
  {
    title: 'another operation',
    given: { kind: 'act', operation: 'garden.dig', inputDigest: 'd-1' },
    isSame: false,
  },
  { title: 'a new passkey', given: { kind: 'add-passkey' }, isSame: false },
] as const)('it answers $isSame when a tap for an act comes with $title', (row) => {
  const asked = { kind: 'act', operation: 'garden.sow', inputDigest: 'd-1' } as const;

  expect(isSamePurpose(asked, row.given)).toBe(row.isSame);
});

test.each([
  { given: 3, isSame: true },
  { given: 4, isSame: false },
])('it answers $isSame when a tap for lock 3 comes for lock $given', (row) => {
  const given = { kind: 'unlock', lockNumber: row.given } as const;

  expect(isSamePurpose({ kind: 'unlock', lockNumber: 3 }, given)).toBe(row.isSame);
});

test('it takes a tap for a new passkey for one', () => {
  expect(isSamePurpose({ kind: 'add-passkey' }, { kind: 'add-passkey' })).toBeTrue();
});
