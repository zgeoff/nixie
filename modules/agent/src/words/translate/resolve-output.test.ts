import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { resolveOutput } from './resolve-output.ts';

function setupTest() {
  const known = new Map([['file-1', 'fle_7q3z']]);

  return {
    resolve: (type: z.ZodType, output: unknown) =>
      resolveOutput(z.toJSONSchema(type), output, {
        shortIDs: {
          readShortID: (subject) => Promise.resolve(known.get(subject.id) ?? null),
          resolve: () => Promise.resolve(null),
        },
        fileType: 'files.file',
        readZone: () => Promise.resolve('UTC'),
        times: 'shown',
        names: 'shown',
        readFile: () => Promise.resolve(null),
      }),
  };
}

test('it finds text from outside under a key that a file names, by the name it shows', async () => {
  const ctx = setupTest();
  const captions = z.record(field.file(), field.outsideText());

  const shown = await ctx.resolve(z.object({ captions }), { captions: { 'file-1': 'a gate' } });

  expect(shown).toStrictEqual({
    value: { captions: { fle_7q3z: 'a gate' } },
    files: [],
    outside: [{ path: ['captions', 'fle_7q3z'], value: 'a gate' }],
    modelTexts: [],
  });
});

test('it finds text a model wrote under a key that a file names, by the name it shows', async () => {
  const ctx = setupTest();
  const captions = z.record(field.file(), field.modelText());

  const shown = await ctx.resolve(z.object({ captions }), { captions: { 'file-1': 'a gate' } });

  expect(shown).toStrictEqual({
    value: { captions: { fle_7q3z: 'a gate' } },
    files: [],
    outside: [],
    modelTexts: [{ path: ['captions', 'fle_7q3z'], value: 'a gate' }],
  });
});

test('it takes text that may be a model’s or from outside as text from outside', async () => {
  const ctx = setupTest();
  const line = z.union([field.modelText(), field.outsideText()]);

  const shown = await ctx.resolve(z.object({ line }), { line: 'a gate' });

  expect(shown).toStrictEqual({
    value: { line: 'a gate' },
    files: [],
    outside: [{ path: ['line'], value: 'a gate' }],
    modelTexts: [],
  });
});

test('it takes a model’s text as from outside when all that holds it may be', async () => {
  const ctx = setupTest();

  const page = z.union([
    z.object({ line: field.modelText() }),
    z.json().meta({ field: 'outside-text' }),
  ]);

  const shown = await ctx.resolve(z.object({ page }), { page: { line: 'a gate' } });

  expect(shown).toStrictEqual({
    value: { page: { line: 'a gate' } },
    files: [],
    outside: [{ path: ['page'], value: '{"line":"a gate"}' }],
    modelTexts: [],
  });
});

test('it reads the branch of a choice before a time in it becomes text', async () => {
  const ctx = setupTest();
  const words = z.object({ at: z.string(), cover: z.string() });
  const photo = z.object({ at: field.time(), cover: field.file() });

  const shown = await ctx.resolve(z.union([words, photo]), { at: 1000, cover: 'file-1' });

  expect(shown.value).toMatchObject({ cover: 'fle_7q3z' });
});
