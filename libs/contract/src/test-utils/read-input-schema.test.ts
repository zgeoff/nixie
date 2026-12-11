import { expect, test } from 'bun:test';
import { eventIterator, oc } from '@orpc/contract';
import { z } from 'zod';
import { readInputSchema } from './read-input-schema';

test("it returns the zod schema of a procedure's input", () => {
  const schema = z.object({ bed: z.string() });

  expect(readInputSchema(oc.input(schema), 'garden.water')).toBe(schema);
});

test('it throws, naming the procedure, for one that takes no input', () => {
  const procedure = oc.output(z.string());

  expect(() => readInputSchema(procedure, 'garden.water')).toThrowWithMessage(
    TypeError,
    'garden.water has no zod input schema',
  );
});

test('it throws, naming the procedure, for one that takes a stream', () => {
  const stream = eventIterator(z.string());
  const procedure = oc.input(stream);

  expect(() => readInputSchema(procedure, 'garden.water')).toThrowWithMessage(
    TypeError,
    'garden.water has no zod input schema',
  );
});
