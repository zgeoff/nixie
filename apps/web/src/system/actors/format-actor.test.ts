import { expect, test } from 'bun:test';
import { formatActor, formatAsker } from './format-actor.ts';

test.each([
  ['actor-owner', 'You'],
  ['actor-assistant', 'nixie'],
  ['actor-system', 'nixie itself'],
  ['actor-gone', 'unknown'],
])('#formatActor names %s as %s', (actorID, expected) => {
  expect(
    formatActor(
      actorID,
      'actor-owner',
      new Map([
        ['actor-assistant', 'nixie'],
        ['actor-system', 'nixie itself'],
      ]),
    ),
  ).toBe(expected);
});

test.each([
  ['actor-owner', 'You asked for this'],
  ['actor-assistant', 'nixie asked for this'],
  ['actor-gone', 'Asked by an unknown actor'],
])('#formatAsker names who asked when %s asked', (actorID, expected) => {
  expect(formatAsker(actorID, 'actor-owner', new Map([['actor-assistant', 'nixie']]))).toBe(
    expected,
  );
});
