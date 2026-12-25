import { expect, test } from 'bun:test';
import { collectWordChanges } from './collect-word-changes.ts';

test.each([
  ['the same words', 'Likes rain', 'Likes rain', [{ kind: 'same', text: 'Likes rain' }]],
  [
    'a word swapped for another',
    'Waters on Monday mornings',
    'Waters on Friday mornings',
    [
      { kind: 'same', text: 'Waters on ' },
      { kind: 'removed', text: 'Monday ' },
      { kind: 'added', text: 'Friday ' },
      { kind: 'same', text: 'mornings' },
    ],
  ],
  [
    'words put at the end',
    'Likes rain ',
    'Likes rain and snow',
    [
      { kind: 'same', text: 'Likes rain ' },
      { kind: 'added', text: 'and snow' },
    ],
  ],
  ['every word taken out', 'Likes rain', '', [{ kind: 'removed', text: 'Likes rain' }]],
] as const)('it marks %s', (_case, before, after, expected) => {
  expect(collectWordChanges(before, after)).toStrictEqual([...expected]);
});
