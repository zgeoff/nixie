import { expect, test } from 'bun:test';
import { isSamePeople } from './is-same-people.ts';

test.each([
  {
    title: 'the same in another order',
    right: ['kim@example.org', 'sam@example.org'],
    isSame: true,
  },
  {
    title: 'the same in another form',
    right: ['Sam@Example.org', 'KIM@example.org'],
    isSame: true,
  },
  {
    title: 'one more',
    right: ['sam@example.org', 'kim@example.org', 'lee@example.org'],
    isSame: false,
  },
  { title: 'one less', right: ['sam@example.org'], isSame: false },
  { title: 'another one', right: ['sam@example.org', 'lee@example.org'], isSame: false },
])('it compares two guests with $title', (row) => {
  expect(isSamePeople(['sam@example.org', 'kim@example.org'], row.right)).toBe(row.isSame);
});
