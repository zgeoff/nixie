import { expect, test } from 'bun:test';
import { buildGuardedForms, isBelowMinimum } from './build-guarded-forms';
import type { GuardedValue } from './build-guarded-forms';
import { hasMarkedForm } from './has-marked-form';
import { scrubMarkedText } from './scrub-marked-text';

test.each([
  { title: 'a text value of 1 character', value: 'e', kind: 'text', isBelow: true },
  { title: 'a text value of 7 characters', value: 'abcdefg', kind: 'text', isBelow: true },
  { title: 'a text value of 8 characters', value: 'abcdefgh', kind: 'text', isBelow: false },
  {
    title: 'a card number of 16 digits',
    value: '4929111122223333',
    kind: 'card_number',
    isBelow: false,
  },
  { title: 'a card code of 3 digits', value: '581', kind: 'card_code', isBelow: false },
] as const)('#isBelowMinimum answers $isBelow for $title with a minimum of 8', (row) => {
  expect(isBelowMinimum({ value: row.value, kind: row.kind, marker: '' }, 8)).toBe(row.isBelow);
});

test('#buildGuardedForms leaves a value shorter than the minimum out of every scrub', () => {
  const values: GuardedValue[] = [
    { value: 'e', kind: 'text', marker: '[vault password removed: A3]' },
  ];

  expect(scrubMarkedText('green leaves', buildGuardedForms(values, 8))).toBe('green leaves');
});

test('#buildGuardedForms cuts each value with the marker that names it', () => {
  const values: GuardedValue[] = [
    { value: 'correct-horse-battery', kind: 'text', marker: '[vault password removed: A3]' },
    { value: '4929111122223333', kind: 'text', marker: '[vault card number removed: B7]' },
    { value: '581', kind: 'card_code', marker: '[vault card code removed: B7]' },
  ];

  const text = 'pw correct-horse-battery card 4929111122223333 code 581 end';

  expect(scrubMarkedText(text, buildGuardedForms(values, 8))).toBe(
    'pw [vault password removed: A3] card [vault card number removed: B7] code [vault card code removed: B7] end',
  );
});

test('#buildGuardedForms keeps a card number whatever the minimum is', () => {
  const values: GuardedValue[] = [
    { value: '4929111122223333', kind: 'card_number', marker: '[n]' },
  ];

  expect(scrubMarkedText('card 4929111122223333', buildGuardedForms(values, 64))).toBe('card [n]');
});

test('#buildGuardedForms keeps a card code whatever the minimum is', () => {
  const values: GuardedValue[] = [{ value: '581', kind: 'card_code', marker: '[c]' }];

  expect(scrubMarkedText('code 581', buildGuardedForms(values, 64))).toBe('code [c]');
});

test('#hasMarkedForm finds a value in a URL and ignores a short one', () => {
  const forms = buildGuardedForms(
    [
      { value: 'e', kind: 'text', marker: '' },
      { value: 'long-enough-secret', kind: 'text', marker: '' },
    ],
    8,
  );

  expect([
    hasMarkedForm('https://site.test/leaves', forms),
    hasMarkedForm('https://site.test/?k=long-enough-secret', forms),
  ]).toStrictEqual([false, true]);
});
