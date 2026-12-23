import { expect, test } from 'bun:test';
import { resolveSchemaRef } from './resolve-schema-ref.ts';

test.each([
  ['a named part', '#/$defs/name', 'a name'],
  ['an older named part with a slash in its name', '#/definitions/a~1b', 'an older name'],
  ['a name with a percent sign that starts no escape', '#/$defs/50%', 'a half'],
  ['a place in a list', '#/anyOf/1', 'the second'],
  ['a pointer with each sign escaped', '#%2F%24defs%2Fname', 'a name'],
  ['a name that holds an escape itself', '#/$defs/a%20b', 'a spaced name'],
])('it gives what a reference names: %s', (_name, ref, title) => {
  const root = {
    $defs: {
      name: { title: 'a name' },
      '50%': { title: 'a half' },
      'a%20b': { title: 'a spaced name' },
    },
    definitions: { 'a/b': { title: 'an older name' } },
    anyOf: [{ title: 'the first' }, { title: 'the second' }],
  };

  expect(resolveSchemaRef(ref, root)).toStrictEqual({ title });
});

test('it gives the root for a bare sign', () => {
  const root = { title: 'the root' };

  expect(resolveSchemaRef('#', root)).toStrictEqual(root);
});

test.each([
  ['a name that every object has', '#/$defs/constructor'],
  ['another document', 'https://example.com/schema.json'],
])('it finds nothing for %s', (_name, ref) => {
  expect(resolveSchemaRef(ref, { $defs: {} })).toBeUndefined();
});
