import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { hasUnclearFileMark } from './has-unclear-file-mark.ts';

function setupTest() {
  const file = field.file();
  const words = z.string();
  const bedKey = z.string().regex(/^bed-/u);
  const changedWords = words.transform((text) => text.trim());
  const photo = z.object({ kind: z.literal('photo'), body: file });
  const note = z.object({ kind: z.literal('note'), body: words });

  const schemas = {
    'a file in a field of its own': z.object({ cover: file.nullable() }),
    'a file under any key': z.record(words, file),
    'a number or a file': z.union([z.number(), file]),
    'a file in one of two kinds of object': z.discriminatedUnion('kind', [photo, note]),
    'a text or a number': z.union([words, z.number()]),
    'a text under a pattern of keys': z.looseRecord(bedKey, words),
    'a file under a pattern of keys': z.looseRecord(bedKey, file),
    'a text or a file': z.object({ body: z.union([words, file]) }),
    'a changed text or a file': z.union([changedWords, file]),
    'a list of texts, or files that may be null': z.array(z.union([words, file.nullable()])),
  } as const;

  return {
    hasUnclear: (name: keyof typeof schemas) =>
      hasUnclearFileMark(z.toJSONSchema(schemas[name], { unrepresentable: 'any' })),
  };
}

test.each([
  ['a file in a field of its own', false],
  ['a file under any key', false],
  ['a number or a file', false],
  ['a file in one of two kinds of object', false],
  ['a text or a number', false],
  ['a text under a pattern of keys', false],
  ['a file under a pattern of keys', true],
  ['a text or a file', true],
  ['a changed text or a file', true],
  ['a list of texts, or files that may be null', true],
] as const)('it answers for %s', (name, isUnclear) => {
  const ctx = setupTest();

  expect(ctx.hasUnclear(name)).toBe(isUnclear);
});
