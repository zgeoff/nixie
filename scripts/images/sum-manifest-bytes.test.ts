import { expect, test } from 'bun:test';
import { sumManifestBytes } from './sum-manifest-bytes.ts';

test('it adds the config and every layer of a manifest', () => {
  const manifest = {
    schemaVersion: 2,
    config: { size: 100 },
    layers: [{ size: 1000 }, { size: 20_000 }],
  };

  expect(sumManifestBytes(manifest)).toBe(21_100);
});

test('it refuses an index, which holds manifests and no layers', () => {
  expect(() => sumManifestBytes({ manifests: [{ size: 5 }] })).toThrow(
    'the image manifest has no config or no layers',
  );
});

test('it refuses a layer with no size', () => {
  expect(() =>
    sumManifestBytes({ config: { size: 1 }, layers: [{ digest: 'sha256:aa' }] }),
  ).toThrow('the image manifest has a config or a layer with no size');
});
