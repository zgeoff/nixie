import { expect, test } from 'bun:test';
import { editInput } from './edit-input.ts';

test('it takes the records an edit cites as sourceIDs', () => {
  const parsed = editInput.parse({
    itemID: 'i7k2q',
    version: 2,
    sourceIDs: [{ type: 'letters.letter', id: 'a' }],
  });

  expect(parsed.sourceIDs).toStrictEqual([{ type: 'letters.letter', id: 'a' }]);
});

test('it refuses sources in place of sourceIDs', () => {
  const parsed = editInput.safeParse({
    itemID: 'i7k2q',
    version: 2,
    sources: [{ type: 'letters.letter', id: 'a' }],
  });

  expect(parsed.success).toBe(false);
});
