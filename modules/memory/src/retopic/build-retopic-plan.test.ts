import { expect, test } from 'bun:test';
import { buildRetopicPlan } from './build-retopic-plan';

test('it refuses a topic with an invisible character, naming the character and its position', () => {
  const plan = buildRetopicPlan(
    [
      {
        itemID: 'item-1',
        shortID: 'abc123',
        state: 'active',
        subject: 'owner',
        isPinned: false,
        labels: { gist: 'a gist', topic: 'errands', triggers: [] },
      },
    ],
    { kind: 'items', shortIDs: ['abc123'] },
    { topic: 'er​rands', subject: 'owner' },
  );

  expect(plan).toStrictEqual({
    status: 'refused',
    code: 'INVISIBLE_CHARACTER',
    message:
      'refused: the new topic holds the invisible character U+200B at position 3. Write it again without that character',
  });
});
