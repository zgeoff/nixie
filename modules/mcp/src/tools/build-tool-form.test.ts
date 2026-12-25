import { expect, test } from 'bun:test';
import { buildToolForm } from './build-tool-form.ts';

test('it drops each keyword that nixie would read as a mark of its own, and keeps a property of the same name', () => {
  const form = buildToolForm({
    type: 'object',
    properties: {
      field: { type: 'string', field: 'file', isShown: true },
      trees: {
        type: 'array',
        items: { anyOf: [{ type: 'string', field: 'subject', subjectTypes: [] }, true] },
      },
    },
    additionalProperties: false,
    $defs: { row: { type: 'integer', field: 'time' } },
    'x-shown': 'first',
  });

  expect(form).toStrictEqual({
    type: 'object',
    properties: {
      field: { type: 'string' },
      trees: { type: 'array', items: { anyOf: [{ type: 'string' }, true] } },
    },
    additionalProperties: false,
    $defs: { row: { type: 'integer' } },
  });
});

test('it keeps null where a keyword can hold it', () => {
  const form = { properties: { row: { type: ['integer', 'null'], default: null } } };

  expect(buildToolForm(form)).toStrictEqual(form);
});

test('it keeps each keyword that says something about the input', () => {
  const form = {
    $id: 'https://garden.example/bed',
    type: 'object',
    not: { required: ['force'] },
    if: { required: ['row'] },
    // oxlint-disable-next-line unicorn/no-thenable -- a form names this keyword so
    then: { required: ['bed'] },
    else: false,
    patternProperties: { '^x': { type: 'string' } },
    propertyNames: { maxLength: 9 },
    dependentRequired: { row: ['bed'] },
    dependencies: { row: ['bed'], bed: { type: 'object' } },
    unevaluatedProperties: false,
  };

  expect(buildToolForm(form)).toStrictEqual(form);
});

test.each([
  ['a field for a pattern that is no pattern', { patternProperties: { '[': {} } }],
  ['a field that needs what is no name', { dependencies: { row: [7] } }],
  ['a field that needs one name with no list', { dependentRequired: { row: 'bed' } }],
  ['an address that is no text', { $anchor: 5 }],
  ['an argument that must go in a header', { type: 'string', 'x-mcp-header': 'Row' }],
  ['a form that is no form', 'string'],
  ['a type that is no type', { type: 'tree' }],
  ['a required argument that is no list', { type: 'object', required: 'bed' }],
  ['a limit that is no number', { type: 'integer', minimum: '1' }],
  ['words to choose from that are no list', { enum: 'pear' }],
  ['a pattern that is no text', { type: 'string', pattern: 7 }],
  ['a pattern that is no pattern', { pattern: '[' }],
  ['a type of nothing', { type: [] }],
  ['a list where one form belongs', { type: 'object', additionalProperties: [{}] }],
  ['a list for the form of an argument', { type: 'object', properties: { bed: [{}] } }],
  ['one form where a list belongs', { anyOf: { type: 'string' } }],
  ['a choice of nothing', { oneOf: [] }],
])('it refuses a form with %s inside it', (_name, inner) => {
  expect(buildToolForm({ type: 'object', properties: { row: inner } })).toBeNull();
});
