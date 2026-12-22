import { expect, test } from 'bun:test';
import { z } from 'zod';
import { fieldMarks } from './field-marks.ts';
import { field } from './field.ts';

test('it keeps the marks of a schema whose parts share an ID, and nothing else they say', () => {
  const schema = z.object({
    cover: field.file({ maxBytes: 8 }).describe('The front.'),
    left: z.string().meta({ id: 'side', examples: ['north'] }),
    right: field.time().meta({ id: 'side', field: 'time' }),
  });

  expect(z.toJSONSchema(schema, { metadata: fieldMarks })).toMatchObject({
    properties: {
      cover: { type: 'string', field: 'file', maxBytes: 8 },
      left: { type: 'string' },
      right: { type: 'integer', field: 'time' },
    },
  });
});
