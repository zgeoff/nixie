import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { buildMarkedSchema } from './build-marked-schema.ts';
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
      'a choice of a time or a file': z.union([field.time(), file]),
      'a choice of a subject or a file': z.union([field.subject(), file]),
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
  { name: 'a choice of a time or a file', value: 'a', paths: [''] },
  { name: 'a choice of a subject or a file', value: 'a', paths: [''] },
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
  const schema = buildMarkedSchema(ctx.schemas[row.name]);
  const found = collectFileFields(schema, row.value);

  expect(found.map((entry) => [entry.path.join('.'), entry.maxBytes])).toStrictEqual(
    row.paths.map((path) => [path, 8]),
  );
});

test.each([
  {
    title: 'words, with the photo branch first',
    isWordsFirst: false,
    value: ['words', 'text'],
    paths: [],
  },
  {
    title: 'a photo, with the words branch first',
    isWordsFirst: true,
    value: ['photo', 'a'],
    paths: ['1'],
  },
  {
    title: 'a list of files, after a list of numbers',
    isWordsFirst: false,
    value: ['a'],
    paths: ['0'],
  },
  {
    title: 'a list of files too long for the photo pair',
    isWordsFirst: false,
    value: ['photo', 'a', 'b'],
    paths: ['0', '1', '2'],
  },
])('it reads the items of a list to pick its branch, for $title', (row) => {
  const file = field.file({ maxBytes: 8 });
  const photo = z.tuple([z.literal('photo'), file]);
  const words = z.tuple([z.literal('words'), z.string()]);
  const pairs = row.isWordsFirst ? [words, photo] : [photo, words];
  const union = z.union([...pairs, z.array(z.number()), z.array(file)]);
  const schema = buildMarkedSchema(union);
  const found = collectFileFields(schema, row.value);

  expect(found.map((entry) => entry.path.join('.'))).toStrictEqual([...row.paths]);
});

test('it holds a file under two fields at once to the types both take, and shows it when either does', () => {
  const shown = z.object({ cover: field.file({ types: ['image/*'], isShown: true }) });
  const typed = z.object({ cover: field.file({ types: ['image/png', 'text/plain'] }) });
  const schema = buildMarkedSchema(z.intersection(shown, typed));

  expect(collectFileFields(schema, { cover: 'a' })).toStrictEqual([
    { path: ['cover'], fileID: 'a', mediaTypes: ['image/png'], maxBytes: null, isShown: true },
  ]);
});

test('it reads the types a field takes and whether the model sees it', () => {
  const schema = buildMarkedSchema(
    z.object({ shown: field.file({ types: ['image/*'], isShown: true }), plain: field.file() }),
  );

  expect(collectFileFields(schema, { shown: 'a', plain: 'b' })).toStrictEqual([
    { path: ['shown'], fileID: 'a', mediaTypes: ['image/*'], maxBytes: null, isShown: true },
    { path: ['plain'], fileID: 'b', mediaTypes: null, maxBytes: null, isShown: false },
  ]);
});

test.each([
  {
    name: 'a hyphen escaped without Unicode mode',
    source: String.raw`^bed\-`,
    flags: '',
    key: 'bed-1',
  },
  { name: 'a case-insensitive prefix', source: '^BED-', flags: 'iu', key: 'bed-1' },
  {
    name: 'a key named on the object prototype',
    source: '^constructor$',
    flags: 'u',
    key: 'constructor',
  },
])('it finds loose record files with $name', (row) => {
  const schema = z
    .looseRecord(z.string().regex(new RegExp(row.source, row.flags)), field.file())
    .optional();

  const value = schema.parse({ [row.key]: 'file-1', 'walk-1': 'plain words' });

  expect(collectFileFields(buildMarkedSchema(schema), value)).toStrictEqual([
    {
      path: [row.key],
      fileID: 'file-1',
      mediaTypes: null,
      maxBytes: null,
      isShown: false,
    },
  ]);
});
