import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { digestFixedToken } from '@heynixie/devices';
import { readReaderTokens } from './read-reader-tokens.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'reader-tokens-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const path = join(folder, 'tokens');

  return {
    path,
    mounted: { readText: (name: string) => readFile(name, 'utf8'), secrets: new Set<string>() },
    writeTokens: (text: string) => {
      writeFileSync(path, text);
    },
  };
}

test('it gives the digest of each token, and hands each to the scrub', async () => {
  const ctx = setupTest();
  const token = 'c'.repeat(32);

  ctx.writeTokens(`${token}\n`);

  const read = await readReaderTokens(ctx.path, ctx.mounted);

  expect({ read, secrets: ctx.mounted.secrets }).toStrictEqual({
    read: { kind: 'read', digests: [digestFixedToken(token)] },
    secrets: new Set([token]),
  });
});

test('it gives none when no file is set', async () => {
  const ctx = setupTest();

  const read = await readReaderTokens(null, ctx.mounted);

  expect(read).toStrictEqual({ kind: 'read', digests: [] });
});

test('it refuses a file that is not there, and names it', async () => {
  const ctx = setupTest();

  const read = await readReaderTokens(ctx.path, ctx.mounted);

  expect(read).toStrictEqual({
    kind: 'refused',
    reason: 'reader-tokens',
    detail: expect.stringContaining(ctx.path),
  });
});

test('it refuses a file whose reader throws at once, and names it', async () => {
  const ctx = setupTest();

  const read = await readReaderTokens(ctx.path, {
    ...ctx.mounted,
    readText: () => {
      throw new Error('the disk is gone');
    },
  });

  expect(read).toStrictEqual({
    kind: 'refused',
    reason: 'reader-tokens',
    detail: expect.stringContaining(`the disk is gone; correct the file ${ctx.path}`),
  });
});

test('it refuses a file with a weak token, and hands none to the scrub', async () => {
  const ctx = setupTest();

  ctx.writeTokens('kitchen\n');

  const read = await readReaderTokens(ctx.path, ctx.mounted);

  expect({ read, secrets: ctx.mounted.secrets }).toStrictEqual({
    read: {
      kind: 'refused',
      reason: 'reader-tokens',
      detail: expect.stringMatching(/^line 1 is no token/u),
    },
    secrets: new Set(),
  });
});
