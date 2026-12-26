import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import invariant from 'tiny-invariant';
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
    writeKeyOf: (key: Buffer) => {
      const path = join(folder, 'root.key');

      writeFileSync(path, key);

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

test.each([
  ['letters, digits and hyphens', 'thistle-Barrow-7731-fennel-Gate9'],
  ['quotes, a backslash and spaces', String.raw`thistle "Barrow"\7731 fennel-Gat`],
  ['a letter outside ASCII', 'thistle-Bärrow-7731-fennel-Gate'],
  ['two lines', 'thistle-Barrow-7731\nfennel-Gate9'],
])('it gives a root key of %s as that text too', (_, text) => {
  const ctx = setupTest();
  const opened = openRootKeyRing(ctx.writeKeyOf(Buffer.from(text)));

  invariant(opened.kind === 'opened', 'the key ring opens');

  expect(opened.rootKeyTexts.slice(5)).toStrictEqual([text]);
});

test('it gives a root key of text without the newline that an editor leaves at its end', () => {
  const ctx = setupTest();
  const opened = openRootKeyRing(ctx.writeKeyOf(Buffer.from('thistle-Barrow-7731-fennel-Gate\n')));

  invariant(opened.kind === 'opened', 'the key ring opens');

  expect(opened.rootKeyTexts.slice(5)).toStrictEqual(['thistle-Barrow-7731-fennel-Gate']);
});

test.each([
  ['a byte that is not UTF-8', 'thistle-Barrow-7731-fennel-Gateÿ', 'latin1'],
  ['a control character', 'thistle-Barrow-7731-fennel-Gate\0', 'utf8'],
  ['spaces alone', '                                ', 'utf8'],
  ['an ordinary word and spaces', 'raincoat                        ', 'utf8'],
] as const)('it gives no text for a root key that holds %s', (_, text, encoding) => {
  const ctx = setupTest();
  const opened = openRootKeyRing(ctx.writeKeyOf(Buffer.from(text, encoding)));

  invariant(opened.kind === 'opened', 'the key ring opens');

  expect(opened.rootKeyTexts).toHaveLength(5);
});
