import { expect, test } from 'bun:test';
import { z } from 'zod';
import { recallInput } from './recall-input.ts';

test('it lists the named items as plain IDs, with the description on the list alone', () => {
  const listed = z.toJSONSchema(recallInput.shape.itemIDs, { io: 'input' });

  expect(listed).toMatchObject({ type: 'array', minItems: 1, items: { type: 'string' } });
  expect(listed.items).not.toHaveProperty('description');
});
