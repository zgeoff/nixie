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

  return { known, shortIDs };
}

test('it shows a file by its short ID in a union whose file branch comes before any text', async () => {
  const ctx = setupTest();
  const result = z.object({ cover: z.union([field.file(), z.string()]) });

  const shown = await resolveShownFiles(
    z.toJSONSchema(result),
    { cover: 'file-1' },
    { readFile: () => Promise.resolve(null), shortIDs: ctx.shortIDs },
  );

  expect(shown).toStrictEqual({
    replacements: [{ path: ['cover'], value: 'fle_7q3z' }],
    names: [],
    namedFiles: [],
  });
});

test('it shows a file that a key names by its short ID', async () => {
  const ctx = setupTest();
  const result = z.object({ captions: z.record(field.file(), z.string()) });

  const shown = await resolveShownFiles(
    z.toJSONSchema(result),
    { captions: { 'file-1': 'the bed in June' } },
    { readFile: () => Promise.resolve(null), shortIDs: ctx.shortIDs },
  );

  expect(shown).toStrictEqual({
    replacements: [{ path: ['captions', 'file-1'], value: 'fle_7q3z', isName: true }],
    names: [],
    namedFiles: [],
  });
});

test('it lists once each file whose name it shows, and none that it shows by the short ID or as damaged', async () => {
  const ctx = setupTest();
  const result = z.object({ files: z.array(field.file()) });

  const infos = new Map([
    ['file-1', { name: 'plan.pdf', mediaType: 'application/pdf', bytes: 12, durationMs: null }],
    ['file-3', { kind: 'damaged' as const }],
  ]);

  ctx.known.set('file-2', 'fle_2m5n');
  ctx.known.set('file-3', 'fle_9t4w');

  const shown = await resolveShownFiles(
    z.toJSONSchema(result),
    { files: ['file-1', 'file-2', 'file-3', 'file-1'] },
    { readFile: (id) => Promise.resolve(infos.get(id) ?? null), shortIDs: ctx.shortIDs },
  );

  expect(shown.namedFiles).toStrictEqual([{ type: 'files.file', id: 'file-1' }]);
});
