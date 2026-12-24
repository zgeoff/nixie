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
])('it reads $title', (row) => {
  const action = buildMockRuledAction({ input: { file: 'cafe\u{301}' } });

  expect(isFieldsMatch({ checks: [row.check] }, action, row.isCovering)).toBe(row.expected);
});
