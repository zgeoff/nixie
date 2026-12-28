import { expect, test } from 'bun:test';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SET_FILES, SHARED_FILES, formatSetName } from '@heynixie/backup-set';
import { writeQuickRepository } from '@heynixie/backup-set/test-utils';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import { resolveProgram } from '@zgeoff/rig/e2e';
import { waitFor } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import { run } from '@zgeoff/testing/process';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildFaultEnv } from '../src/test-utils/recover/build-fault-env.ts';
import { createFaultNixie } from '../src/test-utils/recover/create-fault-nixie.ts';

// CI installs the restic that it names, so there a missing one fails the test.
const isResticMissing =
  process.env['NIXIE_RESTIC_BINARY'] === undefined && process.env['CI'] === undefined;

async function setupTest() {
  const folder = createTempDir('ship-backup').path;
  const dataPath = join(folder, 'nixie.db');
  const filesDir = join(folder, 'files');
  const backupDir = join(folder, 'backup');
  const folders = { NIXIE_FILES_DIR: filesDir, NIXIE_BACKUP_DIR: backupDir };

  const runProgram = async (
    name: string,
    args: readonly string[],
    settings: Readonly<Record<string, string>>,
  ) => {
    const program = await resolveProgram(name);

    const ended = await run(program.command, {
      args,
      cwd: program.cwd,
      env: buildFaultEnv(process.env, { ...folders, ...settings }),
    });

    invariant(
      ended.exitCode === 0,
      `${name} ${args.join(' ')} failed:\n${ended.stdout}${ended.stderr}`,
    );

    return ended.stdout;
  };

  const removeStore = () => {
    for (const name of readdirSync(folder)) {
      if (name.startsWith('nixie.db')) {
        rmSync(join(folder, name), { recursive: true });
      }
    }
  };

  return {
    folder,
    nixie: await createFaultNixie(folder, folders),
    waitForSet: (name: string) =>
      waitFor(() => {
        invariant(existsSync(join(backupDir, name, 'complete')), `set ${name} is not staged yet`);
      }),

    // Stand in for the job on the preceding set. The stage command records the receipt first.
    stageNext: async (set: number) => {
      writeFileSync(
        join(backupDir, formatSetName(set), SET_FILES.receipt),
        JSON.stringify({ format: 1, set, outcome: 'published', publish: set }),
      );

      await runProgram('nixie', ['stage-backup'], {
        NIXIE_DATA_PATH: dataPath,
        NIXIE_ROOT_KEY_PATH: join(folder, 'root.key'),
      });
    },
    writeLegacyFloor: () => {
      writeFileSync(join(backupDir, SHARED_FILES.floor), JSON.stringify({ format: 1, set: 1 }));
    },

    // Without them, the job makes its own, which each restic command takes half a second to open.
    writeQuickRepositories: () => {
      writeQuickRepository(join(folder, 'data-repository'), 'data-word');
      writeQuickRepository(join(folder, 'key-repository'), 'key-word');
    },
    runJob: (args: readonly string[]) =>
      runProgram('backup-job', args, {
        NIXIE_BACKUP_RESTIC: process.env['NIXIE_RESTIC_BINARY'] ?? 'restic',
        NIXIE_BACKUP_DATA_REPOSITORY: join(folder, 'data-repository'),
        NIXIE_BACKUP_DATA_PASSWORD: 'data-word',
        NIXIE_BACKUP_KEY_REPOSITORY: join(folder, 'key-repository'),
        NIXIE_BACKUP_KEY_PASSWORD: 'key-word',
      }),

    // The ID of the first backup in the job's own list, which is data.
    parseFirstID: (listed: string) =>
      z
        .object({ repository: z.literal('data'), snapshotID: z.string() })
        .parse(JSON.parse(listed.split('\n')[0] ?? '')).snapshotID,

    // Gathers a pair from the sets that wait, and resolves to its folder.
    copyFromSet: (set: string, name: string, pairName = 'pair') => {
      const pair = join(folder, pairName);

      mkdirSync(pair, { recursive: true });
      copyFileSync(join(backupDir, set, name), join(pair, name));

      return pair;
    },

    // Leaves the host with the root key alone, as a new one has it.
    emptyHost: () => {
      removeStore();
      rmSync(filesDir, { recursive: true });
      rmSync(backupDir, { recursive: true });
      mkdirSync(filesDir);
    },
    removeStore,
    restore: (from: string) =>
      runProgram('nixie', ['restore', '--from', from, '--yes'], {
        NIXIE_DATA_PATH: dataPath,
        NIXIE_ROOT_KEY_PATH: join(folder, 'root.key'),
      }),
  };
}

test.skipIf(isResticMissing)(
  'it comes back on an empty host from a backup in the list of storage, with its messages and files, including a message forgotten after staging',
  async () => {
    const ctx = await setupTest();

    ctx.writeQuickRepositories();

    await using first = await ctx.nixie.start(null);

    const token = await ctx.nixie.enrol(first);

    const client = ctx.nixie.connect(first, token);

    await ctx.waitForSet('000000000001');

    const fern = await encodeTestPicture({ width: 4, height: 3 }, 'png');
    const uploaded = await client.uploadFile(new File([fern], 'fern.png', { type: 'image/png' }));

    invariant(uploaded.kind === 'uploaded', `nixie took no file: ${JSON.stringify(uploaded)}`);

    const kept = await client.act('conversation.post', {
      text: 'Water the ferns.',
      files: [uploaded.fileID],
    });

    const forgotten = await client.act('conversation.post', { text: 'Hide the trowel.' });

    invariant(kept.kind === 'done' && forgotten.kind === 'done', 'nixie took the messages');

    await ctx.stageNext(1);
    await ctx.waitForSet('000000000002');

    const removed = await client.act('conversation.forget', {
      messageID: forgotten.value.messageID,
    });

    invariant(removed.kind === 'done', 'the message was forgotten after staging');

    await first.stop();
    await ctx.runJob(['run']);

    const listed = await ctx.runJob(['snapshots']);

    const snapshotID = ctx.parseFirstID(listed);

    await ctx.runJob(['fetch', '--to', join(ctx.folder, 'fetched'), '--data-snapshot', snapshotID]);

    ctx.emptyHost();

    await ctx.restore(join(ctx.folder, 'fetched'));

    await using second = await ctx.nixie.start(null);

    const newToken = await ctx.nixie.enrol(second);

    const restored = ctx.nixie.connect(second, newToken);

    const opened = await restored.openFile(uploaded.fileID);
    const read = await restored.act('conversation.read', {});

    invariant(
      opened.kind === 'opened' && read.kind === 'done',
      `nixie doesn't open what it held: ${JSON.stringify({ opened, read })}`,
    );

    const openedBytes = await opened.file.bytes();

    expect({ file: openedBytes, messages: read.value }).toMatchObject({
      file: fern,
      messages: [
        { messageID: kept.value.messageID },
        { messageID: forgotten.value.messageID, text: 'Hide the trowel.' },
      ],
    });
  },
);

test.skipIf(isResticMissing)(
  'it ships the same waiting set after a forget and records its receipt',
  async () => {
    const ctx = await setupTest();

    ctx.writeQuickRepositories();

    await using first = await ctx.nixie.start(null);

    const token = await ctx.nixie.enrol(first);

    const client = ctx.nixie.connect(first, token);

    await ctx.waitForSet('000000000001');

    const posted = await client.act('conversation.post', { text: 'Hide the trowel.' });

    invariant(posted.kind === 'done', 'nixie took the message');

    await client.act('conversation.forget', { messageID: posted.value.messageID });

    const before = await client.act('backups.read', {});

    await first.stop();
    await ctx.runJob(['run']);

    // A start looks for the job's answer at once.
    await using second = await ctx.nixie.start(null);

    const after = await waitFor(async () => {
      const read = await ctx.nixie.connect(second, token).act('backups.read', {});

      invariant(read.kind === 'done' && read.value.state === 'on', 'nixie makes backups');
      invariant(read.value.lastReceivedAtMs !== null, 'nixie has not seen the receipt yet');

      return read;
    });

    expect({ before, after }).toMatchObject({
      before: { value: { lastReceivedAtMs: null, waiting: { set: 1 } } },
      after: { value: { failure: null, waiting: null } },
    });
  },
);

test('it restores a message forgotten after a backup and leaves out one forgotten before it', async () => {
  const ctx = await setupTest();

  await using first = await ctx.nixie.start(null);

  const token = await ctx.nixie.enrol(first);

  const client = ctx.nixie.connect(first, token);

  await ctx.waitForSet('000000000001');

  const kept = await client.act('conversation.post', { text: 'Water the ferns.' });
  const hidden = await client.act('conversation.post', { text: 'Hide the trowel.' });
  const early = await client.act('conversation.post', { text: 'Paint the gate.' });

  invariant(
    kept.kind === 'done' && hidden.kind === 'done' && early.kind === 'done',
    'nixie took the messages',
  );

  await client.act('conversation.forget', { messageID: early.value.messageID });
  await ctx.stageNext(1);
  await ctx.waitForSet('000000000002');

  const pair = ctx.copyFromSet('000000000002', 'nixie.db');

  await client.act('conversation.forget', { messageID: hidden.value.messageID });

  ctx.copyFromSet('000000000002', 'keys.db');

  await first.stop();

  ctx.emptyHost();

  await ctx.restore(pair);

  await using second = await ctx.nixie.start(null);

  const newToken = await ctx.nixie.enrol(second);
  const read = await ctx.nixie.connect(second, newToken).act('conversation.read', {});

  invariant(read.kind === 'done', 'nixie reads the conversation');

  expect(read.value).toMatchObject([
    { messageID: kept.value.messageID, text: 'Water the ferns.' },
    { messageID: hidden.value.messageID, text: 'Hide the trowel.' },
    { messageID: early.value.messageID, state: 'forgotten' },
  ]);
});

test('it stages above a legacy floor after a restore and resume', async () => {
  const ctx = await setupTest();

  await using first = await ctx.nixie.start(null);

  await ctx.waitForSet('000000000001');

  ctx.copyFromSet('000000000001', 'nixie.db');

  const pair = ctx.copyFromSet('000000000001', 'keys.db');

  await first.stop();

  ctx.writeLegacyFloor();
  ctx.removeStore();

  await ctx.restore(pair);

  await using held = await ctx.nixie.start(null);

  const newToken = await ctx.nixie.enrol(held);

  await ctx.nixie.connect(held, newToken).act('kernel.resume', {});
  await held.stop();

  // A start looks at the folder at once.
  await using resumed = await ctx.nixie.start(null);

  await ctx.waitForSet('000000000002');

  const read = await ctx.nixie.connect(resumed, newToken).act('backups.read', {});

  expect(read).toMatchObject({ value: { waiting: { set: 2 }, failure: null } });
});

test('it restores a later snapshot over an earlier one before resuming', async () => {
  const ctx = await setupTest();

  await using first = await ctx.nixie.start(null);

  const token = await ctx.nixie.enrol(first);

  const client = ctx.nixie.connect(first, token);

  await ctx.waitForSet('000000000001');

  const older = await client.act('conversation.post', { text: 'Water the ferns.' });
  const hidden = await client.act('conversation.post', { text: 'Hide the trowel.' });

  invariant(older.kind === 'done' && hidden.kind === 'done', 'nixie took the messages');

  await client.act('conversation.forget', { messageID: hidden.value.messageID });
  await ctx.stageNext(1);
  await ctx.waitForSet('000000000002');

  const earlier = ctx.copyFromSet('000000000002', 'nixie.db', 'earlier');

  ctx.copyFromSet('000000000002', 'keys.db', 'earlier');

  const newer = await client.act('conversation.post', { text: 'Paint the gate.' });
  const alsoHidden = await client.act('conversation.post', { text: 'Lock the shed.' });

  invariant(newer.kind === 'done' && alsoHidden.kind === 'done', 'nixie took the messages');

  await client.act('conversation.forget', { messageID: alsoHidden.value.messageID });
  await ctx.stageNext(2);
  await ctx.waitForSet('000000000003');

  const later = ctx.copyFromSet('000000000003', 'nixie.db', 'later');

  ctx.copyFromSet('000000000003', 'keys.db', 'later');

  await first.stop();
  await ctx.restore(earlier);

  const restored = await ctx.restore(later);

  await using second = await ctx.nixie.start(null);

  const newToken = await ctx.nixie.enrol(second);
  const read = await ctx.nixie.connect(second, newToken).act('conversation.read', {});

  invariant(read.kind === 'done', 'nixie reads the conversation');

  expect(restored).toContain('nixie starts held');

  expect(read.value).toMatchObject([
    { messageID: older.value.messageID },
    { messageID: hidden.value.messageID, state: 'forgotten' },
    { messageID: newer.value.messageID, text: 'Paint the gate.' },
    { messageID: alsoHidden.value.messageID, state: 'forgotten' },
  ]);
});
