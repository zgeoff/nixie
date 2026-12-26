import { expect, test } from 'bun:test';
import { renderConditionNotice } from './render-condition-notice.ts';

test('it says nothing when no condition failed', () => {
  expect(renderConditionNotice([])).toBeNull();
});

test('it names the argument the call omitted when an allow rule could not check its condition', () => {
  expect(
    renderConditionNotice([
      { rule: 'spring-beds', ruling: 'allow', code: 'no_such_key', missing: 'season' },
    ]),
  ).toBe('The rule `spring-beds` needs `season` for its condition, and the call left it out.');
});

test.each([
  ['an ask rule', { rule: 'beds', ruling: 'ask', code: 'no_such_key', missing: 'season' }],
  ['a deny rule', { rule: 'beds', ruling: 'deny', code: 'no_such_key', missing: 'season' }],
  [
    'an allow rule with no argument to name',
    { rule: 'beds', ruling: 'allow', code: 'no_such_key' },
  ],
] as const)('it names the rule and the error alone for %s', (_title, error) => {
  expect(renderConditionNotice([error])).toBe(
    'The condition of the rule `beds` failed with the error no_such_key.',
  );
});

test('it says each failed condition in turn', () => {
  expect(
    renderConditionNotice([
      { rule: 'beds', ruling: 'deny', code: 'not_bool' },
      { rule: 'paths', ruling: 'ask', code: 'input_too_large' },
    ]),
  ).toBe(
    'The condition of the rule `beds` failed with the error not_bool. The condition of the rule `paths` failed with the error input_too_large.',
  );
});

test('it fences a name that holds a backtick whole', () => {
  expect(
    renderConditionNotice([
      { rule: 'spring', ruling: 'allow', code: 'no_such_key', missing: 'sea`son' },
    ]),
  ).toStartWith('The rule `spring` needs `` sea`son `` for its condition');
});
