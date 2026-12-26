import { expect, test } from 'bun:test';
import { z } from 'zod';
import { recallInput } from './recall-input.ts';

test.each([
  { length: 2000, isTaken: true },
  { length: 2001, isTaken: false },
])('it answers $isTaken when asked to take a query of $length emoji', (row) => {
  const parsed = recallInput.safeParse({ query: '🌧'.repeat(row.length) });

  expect(parsed.success).toBe(row.isTaken);
});

test('it lists the length limit of a query in the schema a caller sends', () => {
  expect(z.toJSONSchema(recallInput.shape.query, { io: 'input' })).toMatchObject({
    type: 'string',
    maxLength: 2000,
  });
});

test('it lists the named items as plain IDs, with the description on the list alone', () => {
  const listed = z.toJSONSchema(recallInput.shape.itemIDs, { io: 'input' });

  expect(listed).toMatchObject({ type: 'array', minItems: 1, items: { type: 'string' } });
  expect(listed.items).not.toHaveProperty('description');
});
