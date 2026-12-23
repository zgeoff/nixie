import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
    writeTokens: (text: string) => {
      writeFileSync(path, text);
    },
  };
}

test('it gives the digest of each token, and hands each to the scrub', async () => {
  const ctx = setupTest();

  const mountedSecrets = new Set<string>();

  const token = 'c'.repeat(32);

  ctx.writeTokens(`${token}\n`);

  const read = await readReaderTokens(ctx.path, mountedSecrets);

  expect({ read, mountedSecrets }).toStrictEqual({
    read: { kind: 'read', digests: [digestFixedToken(token)] },
    mountedSecrets: new Set([token]),
  });
});

test('it gives none when no file is set', async () => {
  const read = await readReaderTokens(null, new Set());

  expect(read).toStrictEqual({ kind: 'read', digests: [] });
});

test('it refuses a file that is not there, and names it', async () => {
  const ctx = setupTest();

  const read = await readReaderTokens(ctx.path, new Set());

  expect(read).toStrictEqual({
    kind: 'refused',
    reason: 'reader-tokens',
    detail: expect.stringContaining(ctx.path),
  });
});

test('it refuses a file with a weak token, and hands none to the scrub', async () => {
  const ctx = setupTest();

  const mountedSecrets = new Set<string>();

  ctx.writeTokens('kitchen\n');

  const read = await readReaderTokens(ctx.path, mountedSecrets);

  expect({ read, mountedSecrets }).toStrictEqual({
    read: {
      kind: 'refused',
      reason: 'reader-tokens',
      detail: expect.stringMatching(/^line 1 is no token/u),
    },
    mountedSecrets: new Set(),
  });
});
