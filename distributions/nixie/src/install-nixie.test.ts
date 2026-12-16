import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { manualClock } from '@heynixie/core/test-utils';
import { installNixie } from './install-nixie.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-install-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const config = { dataPath: join(folder, 'nixie.db'), rootKeyPath: join(folder, 'root.key') };

  writeFileSync(config.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

  return {
    config,
    install: () => installNixie(config, { clock: manualClock(Date.UTC(2031, 0, 1)) }),
  };
}

test('it installs into a path that holds no file', () => {
  const ctx = setupTest();

  expect(ctx.install()).toStrictEqual({
    kind: 'installed',
    installationID: expect.any(String),
    actors: [
      expect.objectContaining({ role: 'owner' }),
      expect.objectContaining({ role: 'assistant' }),
    ],
  });
});

test('it refuses an empty file left at the path, such as an import stopped right after creating it', () => {
  const ctx = setupTest();

  writeFileSync(ctx.config.dataPath, '');

  expect(ctx.install()).toStrictEqual({
    kind: 'refused',
    reason: 'check',
    detail: `a file is already at ${ctx.config.dataPath}, left by an earlier install or import; move the file aside and check what it holds before you run again`,
  });
});

test('it refuses a second install of the same path', () => {
  const ctx = setupTest();

  ctx.install();

  expect(ctx.install()).toStrictEqual({
    kind: 'refused',
    reason: 'check',
    detail: `a file is already at ${ctx.config.dataPath}, left by an earlier install or import; move the file aside and check what it holds before you run again`,
  });
});
