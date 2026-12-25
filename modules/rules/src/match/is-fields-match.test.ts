import { expect, test } from 'bun:test';
import { buildMockRuledAction } from '../test-utils/build-mock-ruled-action.ts';
import type { RuleCheck } from '../types.ts';
import { isFieldsMatch } from './is-fields-match.ts';

interface ScalarRow {
  readonly title: string;
  readonly check: RuleCheck;
  readonly isCovering: boolean;
  readonly expected: boolean;
}

test.each<ScalarRow>([
  {
    title: 'an allow of text that only looks the same as a miss',
    check: { arg: 'file', op: 'eq', value: 'caf\u{E9}' },
    isCovering: true,
    expected: false,
  },
  {
    title: 'an allow of a list with text that only looks the same as a miss',
    check: { arg: 'file', op: 'in', value: ['caf\u{E9}'] },
    isCovering: true,
    expected: false,
  },
  {
    title: 'an allow of the same text as a match',
    check: { arg: 'file', op: 'eq', value: 'cafe\u{301}' },
    isCovering: true,
    expected: true,
  },
  {
    title: 'an ask or a deny of text that looks the same as a match',
    check: { arg: 'file', op: 'eq', value: 'caf\u{E9}' },
    isCovering: false,
    expected: true,
  },
  {
    title: 'an ask or a deny of text in another case as a match',
    check: { arg: 'file', op: 'in', value: ['CAF\u{C9}'] },
    isCovering: false,
    expected: true,
  },
  {
    title: 'an ask or a deny of a pattern in another case as a match',
    check: { arg: 'file', op: 'matches', value: 'CAF*' },
    isCovering: false,
    expected: true,
  },
  {
    title: 'an allow of a pattern in another case as a miss',
    check: { arg: 'file', op: 'matches', value: 'CAF*' },
    isCovering: true,
    expected: false,
  },
  {
    title: 'an allow of text in another case as a miss',
    check: { arg: 'file', op: 'in', value: ['Cafe\u{301}'] },
    isCovering: true,
    expected: false,
  },
])('it reads $title', (row) => {
  const action = buildMockRuledAction({ input: { file: 'cafe\u{301}' } });

  expect(isFieldsMatch({ checks: [row.check] }, action, row.isCovering)).toBe(row.expected);
});

test.each([
  [
    'a capital that lower case writes in two ways',
    '\u{39F}\u{394}\u{39F}\u{3A3}*',
    '\u{3BF}\u{3B4}\u{3BF}\u{3C3}\u{3B1}',
  ],
  ['a letter that joins the mark after it once it is lower case', 'J*', 'J\u{30C}x'],
])('it keeps an ask or a deny of a pattern catching %s', (_title, pattern, file) => {
  const checks = [{ arg: 'file', op: 'matches', value: pattern } as const];

  expect(isFieldsMatch({ checks }, buildMockRuledAction({ input: { file } }), false)).toBe(true);
});
