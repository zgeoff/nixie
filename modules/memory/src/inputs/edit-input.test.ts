import { expect, test } from 'bun:test';
import { editInput } from './edit-input.ts';

test('it says how to work out an end time such as until Friday', () => {
  expect(editInput.shape.until.description).toContain(
    'a named day, such as until Friday, at the end of the next such day',
  );
});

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
