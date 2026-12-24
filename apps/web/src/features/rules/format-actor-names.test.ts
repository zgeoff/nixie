import { expect, test } from 'bun:test';
import { formatActorNames } from './format-actor-names.ts';

test.each([
  [
    'the actor of a rule',
    '**Allow** `log.export` when the actor is `actor-1`.',
    '**Allow** `log.export` when the actor is `the host`.',
  ],
  ['an actor nixie has no name for', 'the actor is `actor-2`', 'the actor is `actor-2`'],
  ['a value that holds an ID', '`path` is `logs/actor-1`', '`path` is `logs/actor-1`'],
])('it names %s', (_name, words, expected) => {
  expect(formatActorNames(words, new Map([['actor-1', 'the host']]))).toBe(expected);
});
