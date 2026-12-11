import { expect, test } from 'bun:test';
import { z } from 'zod';
import { findOnlySchema } from './find-only-schema';

test('it returns the one schema of a side', () => {
  const schema = z.object({ bed: z.string() });

  expect(findOnlySchema([schema], 'garden.water')).toBe(schema);
});

test.each([
  ['no list', undefined],
  ['an empty list', []],
])('it returns nothing for a side with %s', (_title, schemas) => {
  expect(findOnlySchema(schemas, 'garden.water')).toBeUndefined();
});

test('it throws, naming the procedure, for a side that stacks two schemas', () => {
  expect(() => findOnlySchema([z.string(), z.number()], 'garden.water')).toThrowWithMessage(
    Error,
    'garden.water stacks 2 schemas on one side',
  );
});
