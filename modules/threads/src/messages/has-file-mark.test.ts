import { expect, test } from 'bun:test';
import { hasFileMark } from './has-file-mark.ts';

test.each([
  ['a field', { type: 'object', properties: { cover: { type: 'string', field: 'file' } } }, true],
  ['a list', { type: 'array', items: { type: 'string', field: 'file' } }, true],
  [
    'a pair',
    { type: 'array', prefixItems: [{ type: 'string' }, { type: 'string', field: 'file' }] },
    true,
  ],
  [
    'an item that a list must hold',
    { type: 'array', contains: { type: 'string', field: 'file' } },
    true,
  ],
  ['a part that another refuses', { type: 'array', not: { type: 'string', field: 'file' } }, true],
  ['a record', { type: 'object', additionalProperties: { type: 'string', field: 'file' } }, true],
  [
    'one branch of a choice',
    { anyOf: [{ type: 'null' }, { type: 'string', field: 'file' }] },
    true,
  ],
  [
    'a definition',
    { $ref: '#/$defs/album', $defs: { album: { type: 'string', field: 'file' } } },
    true,
  ],
  ['no field', { type: 'object', properties: { cover: { type: 'string' } } }, false],
  ['a field with another mark', { type: 'integer', field: 'time' }, false],
  ['a field that is called field', { properties: { field: { const: 'file' } } }, false],
  [
    'a field that is called default',
    { properties: { default: { type: 'string', field: 'file' } } },
    true,
  ],
  [
    'a record by pattern',
    { type: 'object', patternProperties: { '^a': { type: 'string', field: 'file' } } },
    true,
  ],
  ['both parts of a value', { allOf: [{}, { type: 'string', field: 'file' }] }, true],
  ['an example', { type: 'object', examples: [{ field: 'file' }] }, false],
  ['a default', { type: 'object', default: { field: 'file' } }, false],
  ['a note beside the schema', { type: 'object', note: { field: 'file' } }, false],
  ['a schema of true', true, false],
])('it answers for a mark in %s', (_, schema, isMarked) => {
  expect(hasFileMark(schema)).toBe(isMarked);
});
