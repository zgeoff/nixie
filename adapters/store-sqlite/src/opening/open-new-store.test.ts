import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import invariant from 'tiny-invariant';
import { throwHookFailure } from '../test-utils/throw-hook-failure.ts';
import { openNewStore } from './open-new-store.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-new-store-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const files = { dataPath: join(folder, 'nixie.db'), rootKeyPath: join(folder, 'root.key') };

  return {
    files,
    writeKey: () => {
      writeFileSync(files.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));
    },
    open: async () => {
      const opened = await openNewStore(files, {
        log: throwHookFailure,
      });

      if (opened.kind === 'opened') {
        onTestFinished(() => opened.store.close());
      }

      return opened;
    },
  };
}

test('it opens a store in a data file that only its owner can read', async () => {
  const ctx = setupTest();

  ctx.writeKey();

  const opened = await ctx.open();

  expect({ kind: opened.kind, mode: statSync(ctx.files.dataPath).mode & 0o777 }).toStrictEqual({
    kind: 'opened',
    mode: 0o600,
  });
});

test('it refuses a file already at the path, and leaves the file as it was', async () => {
  const ctx = setupTest();

  ctx.writeKey();

  writeFileSync(ctx.files.dataPath, 'a letter');

  const opened = await ctx.open();

  expect({ opened, holds: readFileSync(ctx.files.dataPath, 'utf8') }).toStrictEqual({
    opened: {
      kind: 'refused',
      reason: 'exists',
      detail: `a file is already at ${ctx.files.dataPath}. If nixie already runs from this path, keep using that installation. To start an existing store, run nixie start with its original root key. For a fresh install, keep the file and choose a new path`,
    },
    holds: 'a letter',
  });
});

test.each(['-wal', '-journal', '-shm'])(
  'it keeps an orphaned %s beside a missing database and asks for another install path',
  async (suffix) => {
    const ctx = setupTest();
    const path = ctx.files.dataPath + suffix;

    ctx.writeKey();

    writeFileSync(path, 'a previous installation');

    const opened = await ctx.open();

    invariant(opened.kind === 'refused', 'install must refuse a path with database files');

    expect({
      opened,
      made: existsSync(ctx.files.dataPath),
      kept: readFileSync(path, 'utf8'),
    }).toStrictEqual({
      opened: { kind: 'refused', reason: 'exists', detail: expect.stringContaining('new path') },
      made: false,
      kept: 'a previous installation',
    });
  },
);

test('it refuses a missing root key before it makes the data file', async () => {
  const ctx = setupTest();

  const opened = await ctx.open();

  expect({
    opened,
    made: statSync(ctx.files.dataPath, { throwIfNoEntry: false }),
  }).toStrictEqual({
    opened: {
      kind: 'refused',
      reason: 'missing-root',
      detail: `put the 32-byte root key at ${ctx.files.rootKeyPath}`,
    },
    made: undefined,
  });
});

test('it refuses a data path in a folder that does not exist', async () => {
  const ctx = setupTest();

  ctx.writeKey();

  const dataPath = join(dirname(ctx.files.dataPath), 'missing', 'nixie.db');

  const opened = await openNewStore({ ...ctx.files, dataPath }, { log: () => {} });

  expect(opened).toStrictEqual({
    kind: 'refused',
    reason: 'unwritable',
    detail: expect.stringContaining(dataPath),
  });
});
