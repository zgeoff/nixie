import { expect, test } from 'bun:test';
import { editInput } from './edit-input.ts';

test('it takes the records an edit cites as from', () => {
  const parsed = editInput.parse({
    item: 'i7k2q',
    version: 2,
    from: [{ type: 'letters.letter', id: 'a' }],
  });

  expect(parsed.from).toStrictEqual([{ type: 'letters.letter', id: 'a' }]);
});

test('it refuses sources in place of from', () => {
  const parsed = editInput.safeParse({
    item: 'i7k2q',
    version: 2,
    sources: [{ type: 'letters.letter', id: 'a' }],
  });

  expect(parsed.success).toBe(false);
});
