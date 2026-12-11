import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { memoryExportSchema } from './memory-export-schema';

function setupTest() {
  return {
    readFixtureText: () =>
      Bun.file(join(import.meta.dir, '..', '..', 'fixtures', 'memory-export-v12.json')).text(),
    readEarlierFixtureText: () =>
      Bun.file(join(import.meta.dir, '..', '..', 'fixtures', 'memory-export-v11.json')).text(),
  };
}

test('it accepts the version 12 export file the fixture holds, a removed version, a bridge version and a forgotten source included', async () => {
  const ctx = setupTest();

  const text = await ctx.readFixtureText();

  const fixture: unknown = JSON.parse(text);
  const parsed: unknown = memoryExportSchema.safeParse(fixture).data;

  expect(parsed).toStrictEqual(fixture);
});

test('it reads a version 11 file as versions that cite no event, whose provenance names no checker', async () => {
  const ctx = setupTest();

  const text = await ctx.readEarlierFixtureText();

  const parsed = memoryExportSchema.safeParse(JSON.parse(text)).data;
  const readable = parsed?.items.filter((item) => 'versions' in item) ?? [];
  const versions = readable.flatMap((item) => item.versions);

  expect(parsed?.header.schemaVersion).toBe(11);
  expect(versions.length).toBeGreaterThan(0);
  expect(versions.map((version) => version.sources)).toStrictEqual(versions.map(() => []));

  expect(versions.map((version) => Object.keys(version.provenance))).toSatisfyAll(
    (keys: string[]) => !keys.includes('checkerModel'),
  );
});

test('it rejects a version 12 version with no removed mark', async () => {
  const ctx = setupTest();

  const text = await ctx.readFixtureText();

  const fixture: unknown = JSON.parse(text.replace(/"isRemoved": (?:true|false),\s*/u, ''));
  const result = memoryExportSchema.safeParse(fixture);

  expect(result.success).toBe(false);
});

test('it rejects a version 11 file whose versions hold the version 12 sources', async () => {
  const ctx = setupTest();

  const text = await ctx.readFixtureText();

  const fixture: unknown = JSON.parse(text.replace('"schemaVersion": 12', '"schemaVersion": 11'));
  const result = memoryExportSchema.safeParse(fixture);

  expect(result.success).toBe(false);
});

test('it rejects a version 12 item with no labels', async () => {
  const ctx = setupTest();

  const text = await ctx.readFixtureText();

  const fixture: unknown = JSON.parse(text.replace(/"labels": \{[^}]*\},\s*/u, ''));
  const result = memoryExportSchema.safeParse(fixture);

  expect(result.success).toBe(false);
});

test('it rejects a version 12 span record with no image list', async () => {
  const ctx = setupTest();

  const text = await ctx.readFixtureText();

  const fixture: unknown = JSON.parse(text.replace(/,\s*"images": \[\]/u, ''));
  const result = memoryExportSchema.safeParse(fixture);

  expect(result.success).toBe(false);
});

test('it rejects a file of version 9', async () => {
  const ctx = setupTest();

  const text = await ctx.readFixtureText();

  const fixture: unknown = JSON.parse(text.replace('"schemaVersion": 12', '"schemaVersion": 9'));
  const result = memoryExportSchema.safeParse(fixture);

  expect(result.success).toBe(false);
});

test('it rejects a forgotten item that carries more than its ID and time', () => {
  const result = memoryExportSchema.safeParse({
    header: {
      schemaVersion: 12,
      exportedAt: '2026-10-14T08:00:00.000Z',
      snapshotHash: 'sha256:4be1c0',
    },
    items: [
      {
        itemID: 'e2f84d19-5a7c-4b0e-a3d6-9c1f8b2e4a65',
        forgottenAt: '2026-10-13T18:31:00.000Z',
        text: 'Keeps a spare key under the blue pot',
      },
    ],
    moments: [],
  });

  expect(result.error?.issues).toPartiallyContain({ path: ['items', 0] });
});

test('it rejects a readable item with no version', () => {
  const result = memoryExportSchema.safeParse({
    header: {
      schemaVersion: 12,
      exportedAt: '2026-10-14T08:00:00.000Z',
      snapshotHash: 'sha256:4be1c0',
    },
    items: [
      {
        itemID: '0b7e3c52-6d1f-4a8e-9c2b-5f4d1e7a3b90',
        shortID: 'k3x9m2p7qa',
        state: 'active',
        isPinned: false,
        subject: 'owner',
        versions: [],
        labels: null,
        labelHistory: [],
      },
    ],
    moments: [],
  });

  expect(result.error?.issues).toPartiallyContain({ path: ['items', 0, 'versions'] });
});

test('it rejects a version 12 version with no sources', async () => {
  const ctx = setupTest();

  const text = await ctx.readFixtureText();

  const fixture: unknown = JSON.parse(text.replaceAll(/,\s*"sources": \[[^\]]*\]/gu, ''));
  const result = memoryExportSchema.safeParse(fixture);

  expect(result.success).toBe(false);
});
