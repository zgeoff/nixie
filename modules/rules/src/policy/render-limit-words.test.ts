import { expect, test } from 'bun:test';
import { renderLimitWords } from './render-limit-words.ts';

test('it words a rule without a condition as the rule alone', () => {
  const words = renderLimitWords(
    { name: 'quiet', ruling: 'deny', effects: ['desk.run'] },
    { actor: { id: 'actor-7f3a', label: 'the helper' }, zone: 'UTC', names: new Map() },
  );

  expect(words).toBe('Deny desk.run.');
});

test('it reads the actor in a condition by its label, with turning marks spelled out', () => {
  const words = renderLimitWords(
    {
      name: 'quiet',
      ruling: 'deny',
      effects: ['desk.run'],
      condition: 'actor == "actor-7f3a"',
      note: 'The helper runs nothing.',
    },
    { actor: { id: 'actor-7f3a', label: 'the helper\u{202E}' }, zone: 'UTC', names: new Map() },
  );

  expect(words).toBe(
    'Deny desk.run, when its condition holds. Condition: `actor` is "the helperU+202E"',
  );
});
