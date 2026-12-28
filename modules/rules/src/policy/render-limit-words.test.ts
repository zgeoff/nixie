import { expect, test } from 'bun:test';
import type { RuleBody } from '../types.ts';
import { renderLimitWords } from './render-limit-words.ts';

test.each<[string, RuleBody, string]>([
  [
    'a rule with no condition in one sentence',
    { name: 'no-mail', ruling: 'deny', effects: ['mail.send'] },
    'Deny mail.send.',
  ],
  [
    "a condition after the rule, with the actor's label in place of its ID",
    {
      name: 'quiet',
      ruling: 'deny',
      effects: ['mail.send'],
      condition: 'actor == "actor-7"',
      note: 'Wren sends none.',
    },
    'Deny mail.send, when its condition holds. Condition: `actor` is "Wren"',
  ],
])('it words %s', (_case, body, expected) => {
  const words = renderLimitWords(body, {
    actor: { id: 'actor-7', label: 'Wren' },
    zone: 'UTC',
    names: new Map(),
  });

  expect(words).toBe(expected);
});
