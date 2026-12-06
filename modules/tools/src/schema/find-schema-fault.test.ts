import { expect, test } from 'bun:test';
import { Validator } from '@cfworker/json-schema';
import { findSchemaFault } from './find-schema-fault';

test('it leaves cfworker skipping a format named like an inherited method', () => {
  findSchemaFault({ type: 'string', format: 'hasOwnProperty' });

  expect(
    new Validator({ type: 'string', format: 'hasOwnProperty' }, '2020-12', false).validate(
      'orchard',
    ),
  ).toStrictEqual({ valid: true, errors: [] });
});

test.each([
  {
    name: 'a misspelled keyword in a property',
    schema: { type: 'object', properties: { plum: { type: 'string', minLenght: 2 } } },
    fault: 'the keyword "minLenght", which no check reads',
  },
  {
    name: 'a format that nothing checks',
    schema: { type: 'string', format: 'plum' },
    fault: 'the format "plum", which no check reads',
  },
  {
    name: 'a misspelled keyword in an item',
    schema: { type: 'array', items: { type: 'string', maxLenght: 2 } },
    fault: 'the keyword "maxLenght", which no check reads',
  },
])('it finds $name', (row) => {
  expect(findSchemaFault(row.schema)).toBe(row.fault);
});

test('it finds nothing in a schema of known keywords and a field named like a keyword', () => {
  expect(
    findSchemaFault({
      type: 'object',
      title: 'Orchard',
      properties: { minLenght: { type: 'string', format: 'uri', minLength: 2 } },
    }),
  ).toBeNull();
});

test('it finds a $dynamicRef that is not a string beside a $ref', () => {
  expect(
    findSchemaFault({ type: 'object', properties: { plum: { $ref: '#', $dynamicRef: 123 } } }),
  ).toBe('the keyword "$dynamicRef", whose value must be string');
});

test('it finds an $anchor that is not a string', () => {
  expect(
    findSchemaFault({ $ref: '#true', $defs: { plum: { $anchor: true, type: 'string' } } }),
  ).toBe('the keyword "$anchor", whose value must be string');
});

test('it finds a keyword whose value has the wrong type', () => {
  expect(
    findSchemaFault({ type: 'object', properties: { plum: { type: 'string', minLength: '2' } } }),
  ).toBe('the keyword "minLength", whose value must be number');
});
