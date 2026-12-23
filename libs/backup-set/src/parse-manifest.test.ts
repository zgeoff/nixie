import { expect, test } from 'bun:test';
import { parseManifest } from './parse-manifest.ts';
import type { Manifest } from './types.ts';

function setupTest() {
  const manifest: Manifest = {
    format: 1,
    set: 41,
    why: 'forget',
    stagedAtMs: 5000,
    copyID: 'copy-41',
    logSeq: 4170,
    lines: [{ lineID: 'first', fromSeq: 0 }],
    copies: [{ name: 'nixie.db', bytes: 4096, sha256: 'ab12' }],
  };

  return { manifest };
}

test('it reads the manifest of a set', () => {
  const ctx = setupTest();

  expect(parseManifest(JSON.stringify(ctx.manifest))).toStrictEqual(ctx.manifest);
});

test.each([
  ['of another format', { format: 2 }],
  ['that names a file no set holds', { copies: [{ name: 'root.key', bytes: 1, sha256: 'ab' }] }],
  ['with no position in the log', { logSeq: undefined }],
])('it reads nothing from a manifest %s', (_name, change) => {
  const ctx = setupTest();

  expect(parseManifest(JSON.stringify({ ...ctx.manifest, ...change }))).toBeNull();
});
