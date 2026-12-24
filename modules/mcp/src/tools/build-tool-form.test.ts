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

test.each([
  ['a keyword that nixie cannot check', { not: { type: 'string' } }],
  ['an argument that must go in a header', { type: 'string', 'x-mcp-header': 'Row' }],
  ['a form that is no form', 'string'],
])('it refuses a form with %s inside it', (_name, inner) => {
  expect(buildToolForm({ type: 'object', properties: { row: inner } })).toBeNull();
});
