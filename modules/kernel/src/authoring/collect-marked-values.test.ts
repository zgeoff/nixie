import { expect, test } from 'bun:test';
import { z } from 'zod';
import { buildFieldSchema } from './build-field-schema.ts';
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

  const text = z.string();
  const bText = text.regex(/^b/u);
  const refined = text.refine((words) => words === 'b');
  // oxlint-disable-next-line promise/prefer-await-to-then -- this catch is a zod fallback, not a promise's
  const fallback = z.number().catch(0);
  const piped = bText.pipe(text);
  const namedText = text.meta({ id: 'CollectText' });
  const noted = z.object({ note: text }).describe('words');
  const covered = z.object({ cover: file });
  const closed = z.strictObject({ cover: text });

  return {
    // One line for each file found: its path, then what is special about it.
    render: (schema: unknown, value: unknown) =>
      collectMarkedValues(schema, value)
        .filter((entry) => entry.mark.kind === 'file')
        .map((entry) => {
          const name = entry.isName ? ' name' : '';
          const doubt = entry.isSure ? '' : ' maybe';

          return `${entry.path.join('.')}${name}${doubt}`;
        }),
    kinds: {
      'a link or a file': z.union([z.url(), file]),
      'a patterned text or a file': z.union([bText, file]),
      'a long text or a file': z.union([text.min(9), file]),
      'a refined text or a file': z.union([refined, file]),
      'a piped text or a file': z.union([piped, file]),
      'a trimmed text or a file': z.union([text.trim(), file]),
      'a plain text or a file': z.union([text, file]),
      'a file or a plain text': z.union([file, text]),
      'nothing or a file': z.union([z.never(), file]),
      'two files, one of them refined': z.union([file.refine(() => true), file]),
      'a record of numbers or one of files': z.union([
        z.record(text, z.number()),
        z.record(text, file),
      ]),
      'a record of files': z.record(text, file),
      'a record whose keys are files': z.record(file, text),
      'a record of files under a pattern of keys': z.looseRecord(bText, file),
      'a list with files after its first item': z.tuple([text], file),
      'other keys that hold files': z.object({ note: text }).catchall(file),
      'a named schema with a mark of its own': namedText.meta({ field: 'file' }),
      'a file with a default': z.object({ cover: file.default('b') }),
      'two closed objects at once, or a number': z.union([
        z.intersection(noted, covered),
        z.number(),
      ]),
      'a number read from text, or a file': z.union([z.coerce.number(), file]),
      'a number with a fallback, or a file': z.union([fallback, file]),
      'a record that checks only some keys': z.looseRecord(z.enum(['cover']), file),
      'a file that a transform changes': file.transform((fileID) => ({ fileID })),
      'a closed object, or an open one with a file': z.union([closed, covered]),
    } satisfies Record<string, z.ZodType>,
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
      isSure: true,
      isName: false,
    },
    {
      path: ['bed'],
      mark: { kind: 'id', subjectType: 'garden.bed' },
      value: 'bed-1',
      isSure: true,
      isName: false,
    },
    {
      path: ['about'],
      mark: { kind: 'subject', subjectTypes: ['garden.bed'] },
      value: { type: 'garden.bed', id: 'bed-2' },
      isSure: true,
      isName: false,
    },
    { path: ['at'], mark: { kind: 'time' }, value: 1000, isSure: true, isName: false },
    {
      path: ['words', 0],
      mark: { kind: 'model-text' },
      value: 'Water it.',
      isSure: true,
      isName: false,
    },
  ]);
});

test('it leaves out a marked value that does not fit its field', () => {
  const schema = z.toJSONSchema(z.object({ at: field.time() }));

  expect(collectMarkedValues(schema, { at: 'soon' })).toStrictEqual([]);
});

test.each([
  { name: 'a link or a file', value: 'a', found: [' maybe'] },
  { name: 'a patterned text or a file', value: 'a', found: [' maybe'] },
  { name: 'a long text or a file', value: 'a', found: [' maybe'] },
  { name: 'a refined text or a file', value: 'a', found: [' maybe'] },
  { name: 'a piped text or a file', value: 'a', found: [' maybe'] },
  { name: 'a trimmed text or a file', value: 'a', found: [' maybe'] },
  { name: 'a plain text or a file', value: 'a', found: [] },
  { name: 'a file or a plain text', value: 'a', found: [''] },
  { name: 'nothing or a file', value: 'a', found: [''] },
  { name: 'two files, one of them refined', value: 'a', found: [''] },
  { name: 'a record of numbers or one of files', value: { one: 'a' }, found: ['one'] },
  { name: 'a record whose keys are files', value: { key: 'words' }, found: ['key name'] },
  { name: 'a record of files under a pattern of keys', value: { b1: 'a' }, found: ['b1 maybe'] },
  { name: 'a list with files after its first item', value: ['x', 'a', 'b'], found: ['1', '2'] },
  { name: 'other keys that hold files', value: { note: 'x', more: 'a' }, found: ['more'] },
  { name: 'a named schema with a mark of its own', value: 'a', found: [''] },
  { name: 'a file with a default', value: { cover: 'a' }, found: ['cover'] },
  {
    name: 'two closed objects at once, or a number',
    value: { note: 'x', cover: 'a' },
    found: ['cover'],
  },
] as const)('it says how sure each file is in $name', (row) => {
  const ctx = setupTest();
  const schema = buildFieldSchema(ctx.kinds[row.name], 'output');

  expect(ctx.render(schema, row.value)).toStrictEqual([...row.found]);
});

test('it finds a file in a record under a key that every object has', () => {
  const ctx = setupTest();
  const schema = buildFieldSchema(ctx.kinds['a record of files'], 'output');

  expect(ctx.render(schema, { constructor: 'a' })).toStrictEqual(['constructor']);
});

test('it finds a file in a branch after a text, when the caller asks for every branch', () => {
  const ctx = setupTest();
  const schema = buildFieldSchema(ctx.kinds['a plain text or a file'], 'output');
  const found = collectMarkedValues(schema, 'a', { isEveryBranch: true });

  expect(found.map((entry) => entry.isSure)).toStrictEqual([false]);
});

test('it finds a file in a schema that reaches itself at the same value', () => {
  const ctx = setupTest();
  const schema = { allOf: [{ $ref: '#' }, { type: 'string', field: 'file' }] };

  expect(ctx.render(schema, 'a')).toStrictEqual(['']);
});

test('it walks a schema that reaches one part by very many ways', () => {
  const ctx = setupTest();
  const names = Array.from({ length: 40 }, (_entry, index) => `part${index}`);

  const parts = names.map((name, index) => {
    const next = { $ref: `#/$defs/part${index + 1}`, title: 'a way' };

    return [
      name,
      {
        anyOf: [
          { ...next, format: 'one' },
          { ...next, format: 'two' },
        ],
      },
    ] as const;
  });

  const last = { type: 'string', field: 'file' };
  const $defs = { ...Object.fromEntries(parts), part40: last };

  expect(ctx.render({ $ref: '#/$defs/part0', $defs }, 'a')).toStrictEqual(['']);
});

test.each([
  { name: 'a number read from text, or a file', value: 'a', found: [' maybe'] },
  { name: 'a number with a fallback, or a file', value: 'a', found: [' maybe'] },
  {
    name: 'a record that checks only some keys',
    value: { cover: 'a', note: 'b' },
    found: ['cover maybe', 'note maybe'],
  },
  { name: 'a file that a transform changes', value: 'a', found: [''] },
  {
    name: 'a closed object, or an open one with a file',
    value: { cover: 'a', more: 1 },
    found: ['cover'],
  },
] as const)('it finds each file of an input as it was sent, in $name', (row) => {
  const ctx = setupTest();
  const schema = buildFieldSchema(ctx.kinds[row.name], 'input');

  expect(ctx.render(schema, row.value)).toStrictEqual([...row.found]);
});

test.each([
  [
    'a list with older keywords',
    { items: [{ type: 'string' }], additionalItems: { field: 'file' } },
    ['x', 'a'],
    ['1'],
  ],
  [
    'the other side of a condition',
    { if: { required: ['kind'] }, else: { properties: { cover: { field: 'file' } } } },
    { cover: 'a' },
    ['cover maybe'],
  ],
  [
    'a part that another key brings',
    { dependentSchemas: { kind: { properties: { cover: { field: 'file' } } } } },
    { kind: 1, cover: 'a' },
    ['cover maybe'],
  ],
  [
    'an older named part',
    { $ref: '#/definitions/a~1b', definitions: { 'a/b': { field: 'file' } } },
    'a',
    [''],
  ],
  [
    'a mark beside a reference',
    { $ref: '#/$defs/text', field: 'file', $defs: { text: { type: 'string' } } },
    'a',
    [''],
  ],
  [
    'a branch after one with a keyword nixie does not know',
    { anyOf: [{ type: 'string', shape: 'round' }, { field: 'file' }] },
    'a',
    [' maybe'],
  ],
  [
    'a branch after one that refuses a text',
    { anyOf: [{ not: { type: 'string' } }, { field: 'file' }] },
    'a',
    [''],
  ],
  [
    'a marked object that holds a marked field',
    { field: 'trigger', properties: { cover: { field: 'file' } } },
    { cover: 'a' },
    ['cover'],
  ],
] as const)('it finds each file that a JSON Schema marks in %s', (_name, schema, value, found) => {
  const ctx = setupTest();

  expect(ctx.render(schema, value)).toStrictEqual([...found]);
});

test('it takes text for a field of another mark when the caller names the mark', () => {
  const photo = z.object({ at: field.time(), cover: field.file() });
  const note = z.object({ note: z.string() });
  const schema = z.toJSONSchema(z.union([photo, note]));
  const named = collectMarkedValues(schema, { at: 'soon', cover: 'a' }, { textMarks: ['time'] });
  const unnamed = collectMarkedValues(schema, { at: 'soon', cover: 'a' });

  expect([named.length, unnamed.length]).toStrictEqual([2, 0]);
});
