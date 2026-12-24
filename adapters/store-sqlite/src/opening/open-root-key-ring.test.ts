import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRootKeyRing } from './open-root-key-ring.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-key-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return {
    writeKey: (byteLength: number) => {
      const path = join(folder, 'root.key');

      writeFileSync(path, crypto.getRandomValues(new Uint8Array(byteLength)));

      return path;
    },
    missingPath: join(folder, 'absent.key'),
  };
}

test('it opens a key ring from a 32-byte root key', () => {
  const ctx = setupTest();

  expect(openRootKeyRing(ctx.writeKey(32))).toMatchObject({ kind: 'opened' });
});

test.each([
  ['an empty file', 0],
  ['a short key', 16],
  ['a key one byte short', 31],
  ['a key one byte long', 33],
])('it refuses %s and names its length', (_, byteLength) => {
  const ctx = setupTest();
  const path = ctx.writeKey(byteLength);

  expect(openRootKeyRing(path)).toStrictEqual({
    kind: 'refused',
    reason: 'bad-root',
    detail: `the root key at ${path} holds ${byteLength} bytes; it must hold exactly 32`,
  });
});

test('it refuses a missing key file and says where to put the key', () => {
  const ctx = setupTest();

  expect(openRootKeyRing(ctx.missingPath)).toStrictEqual({
    kind: 'refused',
    reason: 'missing-root',
    detail: `put the 32-byte root key at ${ctx.missingPath}`,
  });
});

test('it gives the root key in each way that a text writes bytes', () => {
  const ctx = setupTest();
  const path = ctx.writeKey(32);
  const key = readFileSync(path);
  const opened = openRootKeyRing(path);

  expect(opened).toMatchObject({
    rootKeyTexts: [
      key.toString('hex'),
      key.toString('hex').toUpperCase(),
      key.toString('base64'),
      key.toString('base64').replace(/=$/u, ''),
      key.toString('base64url'),
    ],
  });
});
