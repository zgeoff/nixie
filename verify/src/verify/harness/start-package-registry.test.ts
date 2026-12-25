import { expect, onTestFinished, test } from 'bun:test';
import { startPackageRegistry } from './start-package-registry.ts';

async function setupTest() {
  const registry = await startPackageRegistry();

  onTestFinished(registry.stop);

  return { ask: (path: string) => fetch(new URL(path, registry.url)) };
}

test('it serves a package whose tarball matches the hash and the size that its document lists', async () => {
  const ctx = await setupTest();
  const answered = await ctx.ask('/tide-ink/1.0.0');
  const document: unknown = await answered.json();
  const packed = await ctx.ask('/tide-ink/-/tide-ink-1.0.0.tgz');
  const tarball = await packed.bytes();

  const files = await new Bun.Archive(tarball).files();

  const sizes = [...files.values()].map((file) => file.size);

  expect([...files.keys()].toSorted()).toStrictEqual([
    'package/dist/tide-ink.js',
    'package/package.json',
  ]);

  expect(document).toStrictEqual({
    name: 'tide-ink',
    version: '1.0.0',
    _npmUser: { name: 'harbour-office' },
    dist: {
      integrity: `sha512-${new Bun.CryptoHasher('sha512').update(tarball).digest('base64')}`,
      unpackedSize: sizes.reduce((sum, size) => sum + size, 0),
    },
  });
});

test('it lists a second version that unpacks to more than 5 MiB', async () => {
  const ctx = await setupTest();
  const answered = await ctx.ask('/tide-ink/2.0.0');
  const document: unknown = await answered.json();

  expect(document).toMatchObject({
    version: '2.0.0',
    dist: { unpackedSize: expect.toSatisfy((size: number) => size > 5 * 1024 * 1024) },
  });
});

test.each(['/tide-ink/3.0.0', '/chart.js/4.4.6', '/@harbour%2Fink/1.0.0'])(
  'it has no package at %s',
  async (path) => {
    const ctx = await setupTest();
    const answered = await ctx.ask(path);

    expect(answered.status).toBe(404);
  },
);
