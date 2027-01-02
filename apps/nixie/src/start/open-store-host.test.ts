import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFolderStorage } from '@heynixie/files';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import { field } from '@heynixie/kernel';
import {
  openInstalledStore,
  openNodeFolder,
  restoreBackup,
  writeBackup,
} from '@heynixie/store-sqlite';
import { seedRestoreStage, throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { listNixieFeatures } from '../schema/list-nixie-features.ts';
import { postTestMessage } from '../test-utils/post-test-message.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';
import { NIXIE_ROLES } from './constants.ts';
import { openStoreHost } from './open-store-host.ts';
import { startNixieHost } from './start-nixie-host.ts';
import { systemIDs } from './system-ids.ts';
import { signInDevice } from './test-utils/sign-in-device.ts';

async function setupTest() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  const root = mkdtempSync(join(tmpdir(), 'nixie-store-host-'));

  stack.defer(() => {
    rmSync(root, { recursive: true, force: true });
  });

  mkdirSync(join(root, 'live'));

  await writeInstalledStore(join(root, 'live'));

  const buildConfig = (folder: string) => ({
    dataPath: join(root, folder, 'nixie.db'),
    rootKeyPath: join(root, folder, 'root.key'),
    homeZone: 'UTC',
  });

  const deps = {
    features: listNixieFeatures(),
    roles: NIXIE_ROLES,
    clock: systemClock,
    ids: systemIDs,
    log: throwHookFailure,
  };

  const startNixie = async (folder: string) => {
    const started = await startNixieHost(buildConfig(folder), deps);

    invariant(started.kind === 'started', 'the host did not start');

    stack.defer(async () => {
      await started.nixie.stop({ graceMs: 0 });
    });

    return started.nixie;
  };

  return {
    startNixie,
    filesDir: join(root, 'files'),

    // Leaves beside the live store the folder that a cut restore leaves.
    writeStage: () => seedRestoreStage(buildConfig('live').dataPath),

    // Names the folder of files by a symlink to the stage, as a setting could.
    linkFilesFolder: (stage: string) => {
      symlinkSync(stage, join(root, 'files-alias'));

      return join(root, 'files-alias');
    },
    readStages: () =>
      readdirSync(join(root, 'live')).filter((name) => name.includes('.restoring-')),

    // Starts the live store as nixie start does, with this folder of files.
    startStore: async (filesDir: string | null) => {
      const config = { ...buildConfig('live'), webDir: null, filesDir };

      const opened = await openInstalledStore(config, deps);

      invariant(opened.kind === 'opened', 'the installed store did not open');

      const started = await openStoreHost(opened, config, {
        ...deps,
        ...(filesDir === null
          ? {}
          : { fileStorage: createFolderStorage(openNodeFolder(filesDir)) }),
      });

      invariant(started.kind === 'started', 'the host did not start');

      stack.defer(async () => {
        await started.nixie.stop({ graceMs: 0 });
      });

      return started.nixie;
    },

    // Backs up the store of the stopped nixie into the folder named saved.
    backUp: async (folder: string) => {
      const config = buildConfig(folder);

      const opened = await openInstalledStore(config, deps);

      invariant(opened.kind === 'opened', 'the installed store did not open');

      try {
        await writeBackup(opened.store, {
          folder: join(root, 'saved'),
          dataPath: config.dataPath,
          filesDir: null,
          listKeptFiles: () => Promise.resolve([]),
          clock: deps.clock,
          ids: deps.ids,
        });
      } finally {
        await opened.store.close();
      }
    },

    // Restores a backup by its path in the test's folder.
    restore: (from: string, folder: string) =>
      restoreBackup({
        features: deps.features,
        roles: deps.roles,
        from: join(root, from),
        dataPath: buildConfig(folder).dataPath,
        filesDir: null,
        rootKeyPath: buildConfig(folder).rootKeyPath,
        listKeptFiles: () => Promise.resolve([]),
        isConfirmed: true,
        warn: () => {},
        log: deps.log,
        clock: deps.clock,
      }),
  };
}

test('it ends every session and code of the backup before it answers, and a host code signs in again', async () => {
  const ctx = await setupTest();
  const backedUp = await ctx.startNixie('live');
  const kept = await signInDevice(backedUp, 'kitchen tablet');
  const signedOut = await signInDevice(backedUp, 'lost phone');
  const issued = await backedUp.hostCommands.act('devices.issue-operator-code', {});

  invariant(issued.kind === 'done', `the code ended ${issued.kind}`);

  await backedUp.stop({ graceMs: 0 });
  await ctx.backUp('live');

  const later = await ctx.startNixie('live');
  const revoked = await later.you.act('devices.revoke', { sessionID: signedOut.sessionID });

  invariant(revoked.kind === 'done', `the sign-out ended ${revoked.kind}`);

  await later.stop({ graceMs: 0 });
  await ctx.restore('saved', 'live');

  const restored = await ctx.startNixie('live');

  const sessions = restored.devices.sessions;

  const keptAfter = await sessions.check(kept.token, { for: 'call' });
  const signedOutAfter = await sessions.check(signedOut.token, { for: 'call' });

  const enrolled = await restored
    .openCapability({ kind: 'signed-out' })
    .actByName('devices.enrol', {
      clientActionID: 'enrol with the code of the backup',
      code: issued.value.code,
      deviceName: 'somebody else',
    });

  const again = await signInDevice(restored, 'new tablet');
  const againAfter = await sessions.check(again.token, { for: 'call' });

  expect({
    keptAfter,
    signedOutAfter,
    enrolled,
    againAfter: againAfter.kind,
  }).toMatchObject({
    keptAfter: { kind: 'refused', sessionID: kept.sessionID },
    signedOutAfter: { kind: 'refused', sessionID: signedOut.sessionID },
    enrolled: { kind: 'done', value: { kind: 'invalid-code' } },
    againAfter: 'live',
  });
});

test('it ends the sessions of a store whose rules deny signing every device out', async () => {
  const ctx = await setupTest();
  const backedUp = await ctx.startNixie('live');
  const tablet = await signInDevice(backedUp, 'kitchen tablet');

  const denied = await backedUp.you.act('rules.change', {
    kind: 'write',
    body: { name: 'keep-devices', ruling: 'deny', effects: ['devices.sign-out-all'] },
  });

  invariant(denied.kind === 'done', `the rule write ended ${denied.kind}`);

  await backedUp.stop({ graceMs: 0 });
  await ctx.backUp('live');
  await ctx.restore('saved', 'live');

  const restored = await ctx.startNixie('live');
  const checked = await restored.devices.sessions.check(tablet.token, { for: 'call' });

  expect(checked.kind).toBe('refused');
});

test('it keeps a device that signed in since the restore, at a second start before you resume', async () => {
  const ctx = await setupTest();

  await ctx.backUp('live');
  await ctx.restore('saved', 'live');

  const first = await ctx.startNixie('live');
  const tablet = await signInDevice(first, 'kitchen tablet');

  await first.stop({ graceMs: 0 });

  const second = await ctx.startNixie('live');
  const checked = await second.devices.sessions.check(tablet.token, { for: 'call' });

  expect({ checked: checked.kind, isHeld: second.host.restoredFrom !== null }).toStrictEqual({
    checked: 'live',
    isHeld: true,
  });
});

test('it ends the sessions again when the same backup is restored a second time', async () => {
  const ctx = await setupTest();
  const backedUp = await ctx.startNixie('live');
  const tablet = await signInDevice(backedUp, 'kitchen tablet');

  await backedUp.stop({ graceMs: 0 });
  await ctx.backUp('live');
  await ctx.restore('saved', 'live');

  const first = await ctx.startNixie('live');

  await first.stop({ graceMs: 0 });
  await ctx.restore('saved', 'live');

  const second = await ctx.startNixie('live');
  const checked = await second.devices.sessions.check(tablet.token, { for: 'call' });

  expect(checked.kind).toBe('refused');
});

test('it clears what a cut restore left beside the store once the start is good', async () => {
  const ctx = await setupTest();

  ctx.writeStage();

  await ctx.startStore(null);

  expect(ctx.readStages()).toStrictEqual([]);
});

test('it keeps a restore stage that the folder of files is named through', async () => {
  const ctx = await setupTest();

  const filesDir = ctx.linkFilesFolder(ctx.writeStage());

  await ctx.startStore(filesDir);

  expect(ctx.readStages()).toStrictEqual(['nixie.db.restoring-a1B2c3']);
});

test('it clears what a cut restore left at a start with no folder of files', async () => {
  const ctx = await setupTest();

  ctx.writeStage();

  await ctx.startNixie('live');

  expect(ctx.readStages()).toStrictEqual([]);
});

test('it opens a fresh attachment after reopening the files folder and reports absent bytes as missing', async () => {
  const ctx = await setupTest();
  const first = await ctx.startStore(ctx.filesDir);
  const bytes = await encodeTestPicture({ width: 12, height: 8 }, 'png');

  const upload = await first.you.act('files.upload', {
    mediaType: 'image/png',
    bytes: bytes.length,
  });

  invariant(upload.kind === 'done', 'the upload was accepted');

  const fileID = field.id('files.file').parse(upload.value.file);

  const stored = await first.files.writeUpload(fileID, { name: 'compass.png', bytes });

  const posted = await postTestMessage(first.you, {
    message: 'Use this compass.',
    files: [fileID],
  });

  invariant(stored.kind === 'stored' && posted.kind === 'done', 'the attachment was saved');

  await first.stop({ graceMs: 0 });

  const reopened = await ctx.startStore(ctx.filesDir);
  const read = await reopened.files.readOpened(fileID);

  const names = readdirSync(ctx.filesDir);

  await openNodeFolder(ctx.filesDir).remove(fileID);

  const missing = await reopened.files.readOpened(fileID);
  const kept = await reopened.you.act('files.open', { file: fileID });

  invariant(read.kind === 'read', 'the attachment opens with its original bytes');

  expect(read.bytes).toStrictEqual(Uint8Array.from(bytes));

  expect({ names, read, missing, kept }).toMatchObject({
    names: [fileID],
    read: {
      kind: 'read',
      file: { id: fileID, name: 'compass.png', mediaType: 'image/png', bytes: bytes.length },
    },
    missing: { kind: 'missing' },
    kept: { kind: 'done', value: { name: 'compass.png' } },
  });
});
