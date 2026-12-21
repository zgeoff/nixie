import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { collectFileFields } from './collect-file-fields.ts';

function setupTest() {
  const file = field.file({ maxBytes: 8 });

  const album = z.object({
    cover: file,
    get inside() {
      return z.array(album);
    },
  });

  return {
    schemas: {
      'a list': z.object({ all: z.array(file) }),
      'a pair': z.tuple([z.string(), file]),
      'a record': z.record(z.string(), file),
      'a choice': z.union([z.number(), file]),
      'a choice of kinds': z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('file'), value: file }),
        z.object({ kind: z.literal('text'), value: z.string() }),
      ]),
      'two limits at once': z.intersection(
        z.object({ cover: file }),
        z.object({ cover: field.file({ maxBytes: 64 }) }),
      ),
      'a schema inside itself': album,
    },
  };
}

test.each([
  { name: 'a list', value: { all: ['a', 'b'] }, paths: ['all.0', 'all.1'] },
  { name: 'a pair', value: ['a', 'b'], paths: ['1'] },
  { name: 'a record', value: { one: 'a' }, paths: ['one'] },
  { name: 'a choice', value: 'a', paths: [''] },
  { name: 'a choice of kinds', value: { kind: 'file', value: 'a' }, paths: ['value'] },
  { name: 'a choice of kinds', value: { kind: 'text', value: 'plain words' }, paths: [] },
  { name: 'two limits at once', value: { cover: 'a' }, paths: ['cover'] },
  {
    name: 'a schema inside itself',
    value: { cover: 'a', inside: [{ cover: 'b', inside: [] }] },
    paths: ['cover', 'inside.0.cover'],
  },
] as const)('it finds each file in $name, with its limit', (row) => {
  const ctx = setupTest();
  const schema = z.toJSONSchema(ctx.schemas[row.name], { unrepresentable: 'any' });
  const found = collectFileFields(schema, row.value);

  expect(found.map((entry) => [entry.path.join('.'), entry.maxBytes])).toStrictEqual(
    row.paths.map((path) => [path, 8]),
  );
});

test('it holds a file under two fields at once to the types both take, and shows it when either does', () => {
  const shown = z.object({ cover: field.file({ types: ['image/*'], isShown: true }) });
  const typed = z.object({ cover: field.file({ types: ['image/png', 'text/plain'] }) });
  const schema = z.toJSONSchema(z.intersection(shown, typed));

  expect(collectFileFields(schema, { cover: 'a' })).toStrictEqual([
    { path: ['cover'], fileID: 'a', mediaTypes: ['image/png'], maxBytes: null, isShown: true },
  ]);
});

test('it reads the types a field takes and whether the model sees it', () => {
  const schema = z.toJSONSchema(
    z.object({ shown: field.file({ types: ['image/*'], isShown: true }), plain: field.file() }),
  );

  expect(collectFileFields(schema, { shown: 'a', plain: 'b' })).toStrictEqual([
    { path: ['shown'], fileID: 'a', mediaTypes: ['image/*'], maxBytes: null, isShown: true },
    { path: ['plain'], fileID: 'b', mediaTypes: null, maxBytes: null, isShown: false },
  ]);
});
