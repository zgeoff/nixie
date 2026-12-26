import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import type { ShortIDs, SubjectRef } from '@heynixie/kernel';
import { z } from 'zod';
import { resolveInput } from './resolve-input.ts';

function setupTest(known: Readonly<Record<string, SubjectRef>>) {
  const shortIDs: ShortIDs = {
    readShortID: () => Promise.resolve(null),
    resolve: (shortID) => Promise.resolve(known[shortID] ?? null),
  };

  const plants = z.array(field.id('garden.plant'));
  const photo = z.tuple([z.literal('photo'), field.file()]);
  const words = z.tuple([z.literal('words'), z.string()]);
  const cover = z.union([field.file(), z.string()]);

  const toolInput = z.strictObject({
    plants,
    source: field.subject(),
    picture: field.file().optional(),
    cover: cover.optional(),
    photoFirst: z.union([photo, words]).optional(),
    wordsFirst: z.union([words, photo]).optional(),
    link: z.union([z.url(), field.file()]).optional(),
    timeOrFile: z.union([field.time(), field.file()]).optional(),
    captions: z.record(field.file(), z.string()).optional(),
  });

  const schema = z.toJSONSchema(toolInput);

  return {
    resolve: (input: unknown) =>
      resolveInput(schema, input, {
        shortIDs,
        fileType: 'files.file',
        readZone: () => Promise.reject(new Error('no field here holds a time')),
      }),
  };
}

test("it resolves a file's short ID in a file field to the file's ID", async () => {
  const ctx = setupTest({
    bed_4k2a: { type: 'garden.bed', id: 'bed-1' },
    fle_7q3z: { type: 'files.file', id: 'file-1' },
  });

  const translated = await ctx.resolve({ plants: [], source: 'bed_4k2a', picture: 'fle_7q3z' });

  expect(translated).toStrictEqual({
    kind: 'translated',
    value: { plants: [], source: { type: 'garden.bed', id: 'bed-1' }, picture: 'file-1' },
  });
});

test("it refuses a file field that holds another record's short ID", async () => {
  const ctx = setupTest({ bed_4k2a: { type: 'garden.bed', id: 'bed-1' } });

  const translated = await ctx.resolve({ plants: [], source: 'bed_4k2a', picture: 'bed_4k2a' });

  expect(translated).toStrictEqual({
    kind: 'invalid',
    issues: [{ path: ['picture'], message: 'is the ID of something else' }],
  });
});

test('it refuses a file field that holds no short ID nixie knows, such as a full file ID', async () => {
  const ctx = setupTest({ bed_4k2a: { type: 'garden.bed', id: 'bed-1' } });

  const translated = await ctx.resolve({
    plants: [],
    source: 'bed_4k2a',
    picture: '0b7c3f52-9d1e-4a8b-b6f0-2e5d7c9a1b34',
  });

  expect(translated).toStrictEqual({
    kind: 'invalid',
    issues: [
      {
        path: ['picture'],
        message: 'is no ID nixie knows. Copy it from the result or message that showed it',
      },
    ],
  });
});

test('it refuses a full file ID in a union whose file branch comes before any text', async () => {
  const ctx = setupTest({ bed_4k2a: { type: 'garden.bed', id: 'bed-1' } });

  const translated = await ctx.resolve({
    plants: [],
    source: 'bed_4k2a',
    cover: '0b7c3f52-9d1e-4a8b-b6f0-2e5d7c9a1b34',
  });

  expect(translated).toStrictEqual({
    kind: 'invalid',
    issues: [
      {
        path: ['cover'],
        message: 'is no ID nixie knows. Copy it from the result or message that showed it',
      },
    ],
  });
});

test("it resolves a file's short ID in the pair a union parses it as, whichever branch comes first", async () => {
  const ctx = setupTest({
    bed_4k2a: { type: 'garden.bed', id: 'bed-1' },
    fle_7q3z: { type: 'files.file', id: 'file-1' },
  });

  const translated = await ctx.resolve({
    plants: [],
    source: 'bed_4k2a',
    photoFirst: ['words', 'plain text'],
    wordsFirst: ['photo', 'fle_7q3z'],
  });

  expect(translated).toStrictEqual({
    kind: 'translated',
    value: {
      plants: [],
      source: { type: 'garden.bed', id: 'bed-1' },
      photoFirst: ['words', 'plain text'],
      wordsFirst: ['photo', 'file-1'],
    },
  });
});

test('it resolves an imported short ID beside a short ID of the new shape', async () => {
  const ctx = setupTest({
    k3x9m2p7qa: { type: 'garden.plant', id: 'plant-1' },
    plt_3k9a: { type: 'garden.plant', id: 'plant-2' },
    m8q2w4z6xc: { type: 'garden.bed', id: 'bed-1' },
  });

  const translated = await ctx.resolve({
    plants: ['k3x9m2p7qa', 'plt_3k9a'],
    source: 'm8q2w4z6xc',
  });

  expect(translated).toStrictEqual({
    kind: 'translated',
    value: { plants: ['plant-1', 'plant-2'], source: { type: 'garden.bed', id: 'bed-1' } },
  });
});

test.each([
  ['a file, by its short ID', 'fle_7q3z', 'file-1'],
  ['a link, as it is', 'https://example.com/bed.png', 'https://example.com/bed.png'],
  ['the short ID of another record, as it is', 'bed_4k2a', 'bed_4k2a'],
])('it passes on in a choice of a link or a file %s', async (_name, link, passed) => {
  const ctx = setupTest({
    bed_4k2a: { type: 'garden.bed', id: 'bed-1' },
    fle_7q3z: { type: 'files.file', id: 'file-1' },
  });

  const translated = await ctx.resolve({ plants: [], source: 'bed_4k2a', link });

  expect(translated).toStrictEqual({
    kind: 'translated',
    value: { plants: [], source: { type: 'garden.bed', id: 'bed-1' }, link: passed },
  });
});

test("it resolves a file's short ID in the name of a key", async () => {
  const ctx = setupTest({
    bed_4k2a: { type: 'garden.bed', id: 'bed-1' },
    fle_7q3z: { type: 'files.file', id: 'file-1' },
  });

  const translated = await ctx.resolve({
    plants: [],
    source: 'bed_4k2a',
    captions: { fle_7q3z: 'the bed in June' },
  });

  expect(translated).toStrictEqual({
    kind: 'translated',
    value: {
      plants: [],
      source: { type: 'garden.bed', id: 'bed-1' },
      captions: { 'file-1': 'the bed in June' },
    },
  });
});

test("it resolves a file's short ID in a choice of a time or a file", async () => {
  const ctx = setupTest({
    bed_4k2a: { type: 'garden.bed', id: 'bed-1' },
    fle_7q3z: { type: 'files.file', id: 'file-1' },
  });

  const translated = await ctx.resolve({
    plants: [],
    source: 'bed_4k2a',
    timeOrFile: 'fle_7q3z',
  });

  expect(translated).toStrictEqual({
    kind: 'translated',
    value: { plants: [], source: { type: 'garden.bed', id: 'bed-1' }, timeOrFile: 'file-1' },
  });
});
