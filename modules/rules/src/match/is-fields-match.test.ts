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

test.each<{ readonly check: RuleCheck; readonly topic: string }>([
  { check: { arg: 'topic', op: 'eq', value: 'Health' }, topic: 'health' },
  { check: { arg: 'topic', op: 'in', value: ['pets', 'health'] }, topic: 'HEALTH' },
  { check: { arg: 'topic', op: 'matches', value: 'Health*' }, topic: 'health records' },
])('it catches $topic for an ask or a deny, and covers it for no allow, by $check', (row) => {
  const action = buildMockRuledAction({ input: { topic: row.topic } });

  expect({
    caught: isFieldsMatch({ checks: [row.check] }, action, false),
    covered: isFieldsMatch({ checks: [row.check] }, action, true),
  }).toStrictEqual({ caught: true, covered: false });
});

test.each<{ readonly check: RuleCheck; readonly value: unknown }>([
  { check: { arg: 'code', op: 'eq', value: 13 }, value: '13' },
  { check: { arg: 'code', op: 'eq', value: '13' }, value: 13 },
  { check: { arg: 'code', op: 'eq', value: '10.50' }, value: 10.5 },
  { check: { arg: 'code', op: 'eq', value: 0.5 }, value: '.5' },
  { check: { arg: 'code', op: 'in', value: [7, 13] }, value: ['13'] },
  { check: { arg: 'code', op: 'eq', value: true }, value: 'true' },
  { check: { arg: 'code', op: 'eq', value: 'true' }, value: true },
])('it catches $value for an ask or a deny, and covers it for no allow, by $check', (row) => {
  const action = buildMockRuledAction({ input: { code: row.value } });

  expect({
    caught: isFieldsMatch({ checks: [row.check] }, action, false),
    covered: isFieldsMatch({ checks: [row.check] }, action, true),
  }).toStrictEqual({ caught: true, covered: false });
});

test('it catches a text by a pattern whose last letter changes in lower case', () => {
  const check: RuleCheck = { arg: 'topic', op: 'matches', value: '\u{39F}\u{3A3}*' };
  const action = buildMockRuledAction({ input: { topic: '\u{39F}\u{3A3}\u{391}' } });

  expect(isFieldsMatch({ checks: [check] }, action, false)).toBe(true);
});
