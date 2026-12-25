import { expect, onTestFinished, test } from 'bun:test';
import { startPackageRegistry } from './start-package-registry.ts';

async function setupTest() {
  const registry = await startPackageRegistry();

  onTestFinished(registry.stop);

  return { ask: (path: string) => fetch(new URL(path, registry.url)) };
}

test('it serves the tarball of the package', async () => {
  const ctx = await setupTest();
  const answered = await ctx.ask('/tide-ink/-/tide-ink-1.0.0.tgz');
  const tarball = await answered.bytes();

  const files = await new Bun.Archive(tarball).files();

  const texts = await Promise.all(
    [...files].map(async ([path, file]) => [path, await file.text()] as const),
  );

  expect(Object.fromEntries(texts)).toStrictEqual({
    'package/package.json': '{"name":"tide-ink","version":"1.0.0","main":"dist/tide-ink.js"}',
    'package/dist/tide-ink.js': expect.stringContaining('globalThis.tideInk = (element, text) =>'),
  });
});

test('it lists the hash and the unpacked size of the tarball that it serves', async () => {
  const ctx = await setupTest();
  const packed = await ctx.ask('/tide-ink/-/tide-ink-1.0.0.tgz');
  const tarball = await packed.bytes();

  const files = await new Bun.Archive(tarball).files();

  const answered = await ctx.ask('/tide-ink/1.0.0');
  const document: unknown = await answered.json();

  expect(document).toStrictEqual({
    name: 'tide-ink',
    version: '1.0.0',
    _npmUser: { name: 'harbour-office' },
    dist: {
      integrity: `sha512-${new Bun.CryptoHasher('sha512').update(tarball).digest('base64')}`,
      unpackedSize: [...files.values()].reduce((sum, file) => sum + file.size, 0),
    },
  });
});

test('it lists a second version that unpacks to 64 MiB, which is more than nixie takes', async () => {
  const ctx = await setupTest();
  const answered = await ctx.ask('/tide-ink/2.0.0');
  const document: unknown = await answered.json();

  expect(document).toStrictEqual({
    name: 'tide-ink',
    version: '2.0.0',
    _npmUser: { name: 'harbour-office' },
    dist: { integrity: expect.stringMatching(/^sha512-/u), unpackedSize: 67_108_864 },
  });
});

test.each(['/tide-ink/3.0.0', '/chart.js/4.4.6', '/@harbour%2Fink/1.0.0'])(
  'it has no package at %s',
  async (path) => {
    const ctx = await setupTest();
    const answered = await ctx.ask(path);
    const text = await answered.text();

    expect({ status: answered.status, text }).toStrictEqual({ status: 404, text: '' });
  },
);
