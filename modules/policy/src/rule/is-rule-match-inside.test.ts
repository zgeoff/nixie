import { expect, test } from 'bun:test';
import type { Rule } from '../types';
import { isRuleMatchInside } from './is-rule-match-inside';

test.each<[string, Rule, Rule]>([
  [
    'the same except block',
    { id: 'r', outcome: 'ask', except: [{ effects: ['delete'] }] },
    { id: 'r', outcome: 'allow', except: [{ effects: ['delete'] }] },
  ],
  [
    'the same effects',
    { id: 'r', outcome: 'ask', effects: ['delete'] },
    { id: 'r', outcome: 'allow', effects: ['delete'] },
  ],
])(
  'it keeps an ask rule outside an allow rule with %s, because the two read a list of effects in opposite ways',
  (_title, inner, outer) => {
    expect(isRuleMatchInside(inner, outer)).toBe(false);
  },
);

test('it keeps a deny rule inside an ask rule with the same except block', () => {
  const inner: Rule = { id: 'r', outcome: 'deny', except: [{ effects: ['delete'] }] };
  const outer: Rule = { id: 'r', outcome: 'ask', except: [{ effects: ['delete'] }] };

  expect(isRuleMatchInside(inner, outer)).toBe(true);
});
