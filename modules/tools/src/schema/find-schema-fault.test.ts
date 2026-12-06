import { expect, test } from 'bun:test';
import { findSchemaFault } from './find-schema-fault';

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

test('it finds a keyword whose value has the wrong type', () => {
  expect(
    findSchemaFault({ type: 'object', properties: { plum: { type: 'string', minLength: '2' } } }),
  ).toBe('the keyword "minLength", whose value must be number');
});
