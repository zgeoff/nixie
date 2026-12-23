import { expect, test } from 'bun:test';
import { z } from 'zod';
import { collectMarkedValues } from './collect-marked-values.ts';
import { field } from './field.ts';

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
      'two fields at once': z.intersection(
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
  { name: 'two fields at once', value: { cover: 'a' }, paths: ['cover', 'cover'] },
  {
    name: 'a schema inside itself',
    value: { cover: 'a', inside: [{ cover: 'b', inside: [] }] },
    paths: ['cover', 'inside.0.cover'],
  },
] as const)('it finds each file in $name', (row) => {
  const ctx = setupTest();
  const schema = z.toJSONSchema(ctx.schemas[row.name], { unrepresentable: 'any' });

  const found = collectMarkedValues(schema, row.value).filter(
    (entry) => entry.mark.kind === 'file',
  );

  expect(found.map((entry) => entry.path.join('.'))).toStrictEqual([...row.paths]);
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
  const schema = z.toJSONSchema(union, { unrepresentable: 'any' });

  const found = collectMarkedValues(schema, row.value).filter(
    (entry) => entry.mark.kind === 'file',
  );

  expect(found.map((entry) => entry.path.join('.'))).toStrictEqual([...row.paths]);
});

test('it gives each mark with its value and its path', () => {
  const words = field.modelText();

  const schema = z.toJSONSchema(
    z.object({
      photo: field.file({ types: ['image/*'], maxBytes: 8, isShown: true }),
      bed: field.id('garden.bed'),
      about: field.subject(['garden.bed']),
      at: field.time(),
      words: z.array(words),
      plain: z.string(),
    }),
    { unrepresentable: 'any' },
  );

  const found = collectMarkedValues(schema, {
    photo: 'fil_9k2',
    bed: 'bed-1',
    about: { type: 'garden.bed', id: 'bed-2' },
    at: 1000,
    words: ['Water it.'],
    plain: 'no mark',
  });

  expect(found).toStrictEqual([
    {
      path: ['photo'],
      mark: { kind: 'file', mediaTypes: ['image/*'], maxBytes: 8, isShown: true },
      value: 'fil_9k2',
    },
    { path: ['bed'], mark: { kind: 'id', subjectType: 'garden.bed' }, value: 'bed-1' },
    {
      path: ['about'],
      mark: { kind: 'subject', subjectTypes: ['garden.bed'] },
      value: { type: 'garden.bed', id: 'bed-2' },
    },
    { path: ['at'], mark: { kind: 'time' }, value: 1000 },
    { path: ['words', 0], mark: { kind: 'model-text' }, value: 'Water it.' },
  ]);
});

test('it leaves out a marked value that does not fit its field', () => {
  const schema = z.toJSONSchema(z.object({ at: field.time() }));

  expect(collectMarkedValues(schema, { at: 'soon' })).toStrictEqual([]);
});
