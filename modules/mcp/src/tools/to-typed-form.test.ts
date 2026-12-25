import { expect, test } from 'bun:test';
import { toCheckedSchema } from './to-checked-schema.ts';
import { toTypedForm } from './to-typed-form.ts';

test.each([
  ['a text that breaks the pattern', { pattern: '^[a-z]+$' }, 'UP 1', false],
  ['a text that fits the pattern', { pattern: '^[a-z]+$' }, 'pear', true],
  ['a number beside a pattern', { pattern: '^[a-z]+$' }, 7, true],
  ['a number under the least', { minimum: 3 }, 2, false],
  ['a list with a wrong entry', { items: { type: 'integer' } }, ['pear'], false],
  [
    'an object with a wrong field',
    { properties: { row: { type: 'integer' } } },
    { row: 'x' },
    false,
  ],
  [
    'an object that lacks a field of either choice',
    { oneOf: [{ required: ['row'] }, { required: ['bed'] }] },
    { tree: 'pear' },
    false,
  ],
  [
    'an object with the field of one choice',
    { oneOf: [{ required: ['row'] }, { required: ['bed'] }] },
    { row: 1 },
    true,
  ],
  [
    'a value that breaks a choice beside allOf',
    { anyOf: [{ type: 'string' }], allOf: [{ minLength: 2 }] },
    7,
    false,
  ],
  [
    'a value that breaks a part it names',
    { allOf: [{ $ref: '#/$defs/row' }], $defs: { row: { type: 'integer' } } },
    'pear',
    false,
  ],
  [
    'a letter that only a Unicode pattern names',
    { type: 'string', pattern: String.raw`^\p{L}+$` },
    'Rosé',
    true,
  ],
  [
    'an object without a required field that nothing else names',
    { type: 'object', required: ['row'] },
    {},
    false,
  ],
  [
    'an object whose required field breaks the form of the rest',
    { required: ['row'], additionalProperties: { type: 'integer' } },
    { row: 'pear' },
    false,
  ],
])('it checks %s against a form that names no type', (_name, form, value, fits) => {
  expect(toCheckedSchema(form)?.schema.safeParse(value).success).toBe(fits);
});

test('it leaves a form that names each type as it is', () => {
  const form = {
    type: 'object',
    properties: { bed: { type: 'string', pattern: '^b' }, row: { enum: [1, null] } },
    $defs: { tree: { type: ['string', 'null'] } },
  };

  expect(toTypedForm(form)).toStrictEqual(form);
});
