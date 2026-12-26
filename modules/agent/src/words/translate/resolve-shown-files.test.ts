import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import type { ShortIDs } from '@heynixie/kernel';
import { z } from 'zod';
import { resolveShownFiles } from './resolve-shown-files.ts';

function setupTest() {
  const known = new Map([['file-1', 'fle_7q3z']]);

  const shortIDs: ShortIDs = {
    readShortID: (subject) => Promise.resolve(known.get(subject.id) ?? null),
    resolve: () => Promise.resolve(null),
  };

  return { shortIDs };
}

test('it shows a file by its short ID in a union whose file branch comes before any text', async () => {
  const ctx = setupTest();
  const result = z.object({ cover: z.union([field.file(), z.string()]) });

  const shown = await resolveShownFiles(
    z.toJSONSchema(result),
    { cover: 'file-1' },
    { readFile: () => Promise.resolve(null), fileType: 'files.file', shortIDs: ctx.shortIDs },
  );

  expect(shown).toStrictEqual({
    replacements: [{ path: ['cover'], value: 'fle_7q3z' }],
    names: [],
  });
});

test('it shows a file that a key names by its short ID', async () => {
  const ctx = setupTest();
  const result = z.object({ captions: z.record(field.file(), z.string()) });

  const shown = await resolveShownFiles(
    z.toJSONSchema(result),
    { captions: { 'file-1': 'the bed in June' } },
    { readFile: () => Promise.resolve(null), fileType: 'files.file', shortIDs: ctx.shortIDs },
  );

  expect(shown).toStrictEqual({
    replacements: [{ path: ['captions', 'file-1'], value: 'fle_7q3z', isName: true }],
    names: [],
  });
});
