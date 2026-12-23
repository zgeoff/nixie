import { expect, test } from 'bun:test';
import { z } from 'zod';
import { buildFieldSchema } from './build-field-schema.ts';
import { field } from './field.ts';

test('it refuses a file inside a template literal, which no check could find', () => {
  const page = z.templateLiteral([field.file().optional(), ':', z.string()]);

  expect(() => buildFieldSchema(z.object({ page }), 'input')).toThrow(/a field of its own/u);
});

test('it takes a template literal with no file', () => {
  const page = z.templateLiteral([z.string(), ':', z.number()]);

  expect(buildFieldSchema(page, 'input')).toMatchObject({ type: 'string' });
});
