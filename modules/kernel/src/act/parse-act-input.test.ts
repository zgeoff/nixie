import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import { invalid } from '../authoring/invalid.ts';
import type { AnyOperation } from '../types.ts';
import { parseActInput } from './parse-act-input.ts';

function setupTest() {
  const waterInput = z.object({ bed: z.string().trim().min(1), litres: z.number().max(20) });

  const operation: AnyOperation = {
    description: 'Waters one bed.',
    input: waterInput,
    output: z.null(),
    check: (value: z.infer<typeof waterInput>) =>
      value.litres === 13 ? invalid('litres', 'pick another amount') : undefined,
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Water a bed.', fields: [] }),
    apply: () => done(null),
  };

  return { parse: (input: unknown) => parseActInput(operation, input) };
}

test('it parses plain input through the schema and freezes the value it returns', () => {
  const ctx = setupTest();
  const parsed = ctx.parse({ bed: '  north  ', litres: 3 });

  expect(parsed).toStrictEqual({
    kind: 'parsed',
    value: { bed: 'north', litres: 3 },
    plain: { bed: '  north  ', litres: 3 },
  });
});

test('it returns a frozen value that a policy cannot change', () => {
  const ctx = setupTest();
  const parsed = ctx.parse({ bed: 'north', litres: 3 });

  invariant(parsed.kind === 'parsed');

  expect(Object.isFrozen(parsed.value)).toBeTrue();
});

test.each([
  [
    'a value that is not plain data',
    { bed: 'north', litres: 3, at: new Date(0) },
    { path: [], message: expect.any(String) },
  ],
  [
    'a value the schema refuses',
    { bed: 'north', litres: 30 },
    { path: ['litres'], message: expect.any(String), code: 'too_big' },
  ],
])('it returns invalid for %s', (_name, input, issue) => {
  const ctx = setupTest();

  expect(ctx.parse(input)).toStrictEqual({ kind: 'invalid', issues: [issue] });
});

test("it parses a value the operation's check would refuse, and leaves the check to the action", () => {
  const ctx = setupTest();

  expect(ctx.parse({ bed: 'north', litres: 13 })).toStrictEqual({
    kind: 'parsed',
    value: { bed: 'north', litres: 13 },
    plain: { bed: 'north', litres: 13 },
  });
});
