import { expect, test } from 'bun:test';
import { z } from 'zod';
import { contentFields } from './content-fields.ts';

test('it lists the length limit of each trigger in the schema a caller sends', () => {
  expect(z.toJSONSchema(contentFields.triggers, { io: 'input' })).toMatchObject({
    items: { type: 'string', maxLength: 60 },
  });
});

test.each([
  { name: 'a trigger of only spaces', triggers: ['   '] },
  { name: 'a trigger longer than 60 characters', triggers: ['g'.repeat(61)] },
])('it refuses $name', (row) => {
  expect(contentFields.triggers.safeParse(row.triggers).success).toBe(false);
});

test('it counts an emoji as one character of a trigger', () => {
  expect(contentFields.triggers.safeParse(['🌧'.repeat(60)]).success).toBe(true);
});

test('it trims each trigger', () => {
  expect(contentFields.triggers.parse(['  dentist  '])).toStrictEqual(['dentist']);
});
