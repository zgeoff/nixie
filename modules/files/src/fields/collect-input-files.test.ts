import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { buildInputSchemas, collectInputFiles } from './collect-input-files.ts';

function setupTest() {
  return {
    collect: (type: z.ZodType, sent: unknown) =>
      collectInputFiles({
        type,
        schemas: buildInputSchemas(type),
        sent,
        parsed: type.parse(sent),
      }).map((found) => {
        const doubt = found.isSure ? '' : ' maybe';

        return `${found.path.join('.')}: ${found.fileID}${doubt}`;
      }),
  };
}

test.each([
  ['a default', (file: z.ZodType) => z.object({ cover: file.default('a') }), {}],
  ['a file sent as it is', (file: z.ZodType) => z.object({ cover: file }), { cover: 'a' }],
  [
    'a file that a transform changes',
    (file: z.ZodType) => {
      const cover = file.transform((id) => ({ id }));

      return z.object({ cover });
    },
    { cover: 'a' },
  ],
  [
    'a file whose ID is changed before it is read',
    (file: z.ZodType) => {
      const cover = z.preprocess((sent) => String(sent).trim(), file);

      return z.object({ cover });
    },
    { cover: ' a ' },
  ],
] as const)('it finds %s', (_name, build, sent) => {
  const ctx = setupTest();
  const type = build(field.file());

  expect(ctx.collect(type, sent)).toStrictEqual(['cover: a']);
});

test('it is unsure of a file in a text that the parser may read as a number', () => {
  const ctx = setupTest();
  const read = z.coerce.number();
  const type = z.union([read, field.file()]);

  expect(ctx.collect(type, '5')).toStrictEqual([': 5 maybe']);
});

test('it holds a default to the rule of every branch that may have given it', () => {
  const cover = z.union([field.file(), field.file({ maxBytes: 4 }).default('a')]);
  const type = z.object({ cover });
  const schemas = buildInputSchemas(type);

  expect(collectInputFiles({ type, schemas, sent: {}, parsed: type.parse({}) })).toStrictEqual([
    {
      path: ['cover'],
      fileID: 'a',
      mediaTypes: null,
      maxBytes: 4,
      isShown: false,
      isSure: true,
      isName: false,
    },
  ]);
});

test.each([
  [
    'a default of the file, after a text',
    (file: z.ZodType) => {
      const cover = z.union([z.string(), file.default('a')]);

      return z.object({ cover });
    },
    {},
    ['cover: a maybe'],
  ],
  [
    'a file that becomes another file',
    () =>
      field
        .file()
        .transform(() => 'b')
        .pipe(field.file()),
    'a',
    [': b', ': a maybe'],
  ],
  [
    'a file in a set',
    (file: z.ZodType) => z.preprocess((sent) => new Set([sent]), z.set(file)),
    'a',
    [': a maybe'],
  ],
  ['a text before a file, as no file', (file: z.ZodType) => z.union([z.string(), file]), 'a', []],
] as const)('it takes %s', (_name, build, sent, found) => {
  const ctx = setupTest();
  const type = build(field.file());

  expect(ctx.collect(type, sent)).toStrictEqual([...found]);
});
