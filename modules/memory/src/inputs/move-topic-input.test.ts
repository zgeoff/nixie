import { expect, test } from 'bun:test';
import { toItemID } from '../items/to-item-id.ts';
import { moveTopicInput } from './move-topic-input.ts';

test.each([
  ['a whole topic', { from: { topic: 'Places', subject: 'owner' } }],
  ['single items', { items: [toItemID('a')] }],
])('it takes a move of %s', (_title, moved) => {
  const input = { ...moved, to: { topic: 'Town', subject: 'owner' } };

  expect(moveTopicInput.safeParse(input)).toMatchObject({ success: true, data: input });
});

test.each([
  ['both', { from: { topic: 'Places', subject: 'owner' }, items: [toItemID('a')] }],
  ['neither', {}],
])('it refuses a move that names %s, and says to give one', (_title, moved) => {
  const parsed = moveTopicInput.safeParse({ ...moved, to: { topic: 'Town', subject: 'owner' } });

  expect(parsed.error?.issues).toMatchObject([{ message: 'give exactly one of from and items' }]);
});
