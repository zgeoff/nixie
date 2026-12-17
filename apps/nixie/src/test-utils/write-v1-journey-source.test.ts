import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readV1JourneyReachable } from './read-v1-journey-reachable.ts';
import { writeV1JourneySource } from './write-v1-journey-source.ts';
import type { V1JourneyVariant } from './write-v1-journey-source.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-v1-journey-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  return { folder, write: (variant: V1JourneyVariant) => writeV1JourneySource(folder, variant) };
}

test.each(['journey', 'empty'] as const)(
  'it writes %s stores that match the fingerprint taken from the stopped v1 source',
  async (variant) => {
    const ctx = await setupTest();
    const source = await ctx.write(variant);

    const digest = async (name: string) => {
      const bytes = await Bun.file(join(source.sourceDir, name)).bytes();

      return new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
    };

    const dataDigest = await digest('nixie.db');
    const keysDigest = await digest('keys.db');
    const fingerprint = await Bun.file(source.fingerprintPath).text();

    expect(fingerprint).toBe(`${dataDigest}  nixie.db\n${keysDigest}  keys.db\n`);
  },
);

test('it writes only the two stopped stores, with no journal beside them', async () => {
  const ctx = await setupTest();
  const source = await ctx.write('journey');
  const names = await readdir(source.sourceDir);

  expect(names.toSorted()).toStrictEqual(['keys.db', 'nixie.db']);
});

test('it writes a source that holds none of the texts v1 erased before it stopped', async () => {
  const ctx = await setupTest();
  const source = await ctx.write('journey');
  const reachable = await readV1JourneyReachable();

  const bytes = [
    await Bun.file(join(source.sourceDir, 'nixie.db')).text(),
    await Bun.file(join(source.sourceDir, 'keys.db')).text(),
  ].join('');

  expect(reachable.sentinels.filter((sentinel) => bytes.includes(sentinel))).toStrictEqual([]);
});

test.each(['journey', 'empty'] as const)(
  'it writes a %s source whose only stored folder is the scratch folder of the generator that made it',
  async (variant) => {
    const ctx = await setupTest();
    const source = await ctx.write(variant);

    const bytes = [
      await Bun.file(join(source.sourceDir, 'nixie.db')).text(),
      await Bun.file(join(source.sourceDir, 'keys.db')).text(),
    ].join('');

    const folders =
      bytes.match(/\/(?:home|tmp|Users|root|var|mnt|opt|srv|private)\/[\w./-]+/gu) ?? [];

    expect(folders).toSatisfyAll((folder: string) => folder.startsWith('/mnt/v1-fixture/'));
  },
);

test('it writes the deployment key readable by its owner alone', async () => {
  const ctx = await setupTest();
  const source = await ctx.write('journey');
  const key = await stat(source.keyPath);

  expect(key.mode & 0o777).toBe(0o400);
});
