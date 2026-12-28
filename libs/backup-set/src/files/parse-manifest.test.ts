import { expect, test } from 'bun:test';
import type { Manifest } from '../types.ts';
import { parseManifest } from './parse-manifest.ts';

function setupTest() {
  const manifest: Manifest = {
    format: 1,
    set: 41,
    why: 'forget',
    stagedAtMs: 5000,
    hasFilesFolder: true,
    lacksFiles: false,
    copyID: 'copy-41',
    logSeq: 4170,
    lines: [{ lineID: 'first', fromSeq: 0 }],
    copies: [
      { name: 'nixie.db', bytes: 4096, sha256: 'ab'.repeat(32) },
      { name: 'keys.db', bytes: 512, sha256: 'cd'.repeat(32) },
    ],
  };

  return { manifest };
}

test('it reads the manifest of a set', () => {
  const ctx = setupTest();

  expect(parseManifest(JSON.stringify(ctx.manifest))).toStrictEqual(ctx.manifest);
});

test('it reads a set with a staged copy of its files', () => {
  const ctx = setupTest();
  const manifest: Manifest = { ...ctx.manifest, stagedFiles: ['sealed'], why: 'schedule' };

  expect(parseManifest(JSON.stringify(manifest))).toStrictEqual(manifest);
});

test.each([
  ['of another format', { format: 2 }],
  ['with a false marker for staged files', { stagedFiles: false }],
  [
    'that names a file no set holds',
    {
      copies: [
        { name: 'nixie.db', bytes: 1, sha256: 'ab'.repeat(32) },
        { name: 'root.key', bytes: 1, sha256: 'ab'.repeat(32) },
      ],
    },
  ],
  ['with no keys', { copies: [{ name: 'nixie.db', bytes: 1, sha256: 'ab'.repeat(32) }] }],
  [
    'that names one file twice',
    {
      copies: [
        { name: 'nixie.db', bytes: 1, sha256: 'ab'.repeat(32) },
        { name: 'nixie.db', bytes: 1, sha256: 'ab'.repeat(32) },
      ],
    },
  ],
  [
    'with a checksum that is no SHA-256',
    {
      copies: [
        { name: 'nixie.db', bytes: 1, sha256: 'not a checksum' },
        { name: 'keys.db', bytes: 1, sha256: 'ab'.repeat(32) },
      ],
    },
  ],
  ['with no position in the log', { logSeq: undefined }],
])('it reads nothing from a manifest %s', (_name, change) => {
  const ctx = setupTest();

  expect(parseManifest(JSON.stringify({ ...ctx.manifest, ...change }))).toBeNull();
});
