import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import type { ShortIDs, SubjectRef } from '@heynixie/kernel';
import { z } from 'zod';
import { resolveToolInput } from './resolve-tool-input.ts';

function setupTest(known: Readonly<Record<string, SubjectRef>>) {
  const shortIDs: ShortIDs = {
    readShortID: () => Promise.resolve(null),
    resolve: (shortID) => Promise.resolve(known[shortID] ?? null),
  };

  const plants = z.array(field.id('garden.plant'));

  const schema = z.toJSONSchema(
    z.strictObject({ plants, source: field.subject(), picture: field.file().optional() }),
  );

  return {
    resolve: (input: unknown) => resolveToolInput(schema, input, shortIDs, 'Australia/Sydney'),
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
    issues: [{ path: ['picture'], message: 'is no short ID nixie knows' }],
  });
});

test('it resolves an imported v1 short ID beside a short ID of the new shape', async () => {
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
