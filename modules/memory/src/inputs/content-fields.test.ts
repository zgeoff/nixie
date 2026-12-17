import { expect, test } from 'bun:test';
import { z } from 'zod';
import { contentFields } from './content-fields.ts';

test('it lists the length limit of each trigger in the schema a caller sends', () => {
  expect(z.toJSONSchema(contentFields.triggers, { io: 'input' })).toMatchObject({
    items: { type: 'string', maxLength: 100 },
  });
});

test.each([
  { name: 'a trigger of only spaces', triggers: ['   '] },
  { name: 'a trigger longer than 100 characters', triggers: ['g'.repeat(101)] },
])('it refuses $name', (row) => {
  expect(contentFields.triggers.safeParse(row.triggers).success).toBe(false);
});

test('it trims each trigger', () => {
  expect(contentFields.triggers.parse(['  dentist  '])).toStrictEqual(['dentist']);
});
