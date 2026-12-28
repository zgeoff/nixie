import { expect, test } from 'bun:test';
import { buildMockSnapshotMark } from '../test-utils/build-mock-snapshot-mark.ts';
import { openResticRepository } from './open-restic-repository.ts';
import type { ResticCall, ResticEnd } from './types.ts';

function setupTest() {
  const calls: ResticCall[] = [];
  const ends: Partial<ResticEnd>[] = [];
  const mark = buildMockSnapshotMark({ publish: 2, logSeq: 9, copyID: 'copy', set: 4 });

  const open = (access: 'reads' | 'writes') =>
    openResticRepository({
      label: 'data',
      settings: { address: 'rest:https://sam:gate@shed.test/data', password: 'open sesame' },
      resticPath: 'restic',
      storageEnv: {
        AWS_REGION: 'garden',
        AZURE_ACCOUNT_SAS: 'larkspur',

        // Each is a part of the address or of a failure's words.
        SHED_TOKEN: 'shed.test',
        USER: 'backup',
      },
      access,
      startRestic: (call) => {
        calls.push(call);

        return Promise.resolve({ exitCode: 0, stdout: '', stderr: '', ...ends.shift() });
      },
    });

  return {
    mark,
    calls,
    open,

    // What each next call to restic ends with.
    end: (...next: readonly Partial<ResticEnd>[]) => {
      ends.push(...next);
    },
    readArgs: () => calls.map((call) => call.command.slice(2).join(' ')),
  };
}

test('it finds no repository where there is none, and makes one when asked', async () => {
  const ctx = setupTest();
  const repository = ctx.open('writes');

  ctx.end({ exitCode: 10 });

  const found = await repository.readSnapshots();

  await repository.create();

  expect({ found, args: ctx.readArgs() }).toStrictEqual({
    found: null,
    args: ['snapshots --json', 'init'],
  });
});

test('it lists as unfinished only its own snapshots that hold the tag', async () => {
  const ctx = setupTest();
  const own = ['publish-2', 'seq-9', 'copy-copy', 'set-4', 'why-schedule', 'line-0-0-first'];

  // The form that restic lists a time in, in the zone of its host.
  const time = '2031-02-03T22:00:00.123456789+13:00';
  const shippedAtMs = Date.UTC(2031, 1, 3, 9, 0, 0, 123);

  ctx.end({
    stdout: JSON.stringify([
      { id: 'finished', time, paths: ['/files'], tags: own },
      { id: 'cut short', time, paths: ['/files'], tags: [...own, 'unfinished'] },
      { id: 'foreign', time, paths: ['/photos'], tags: ['unfinished'] },
    ]),
  });

  const listed = await ctx.open('writes').listSnapshots();

  expect(listed).toStrictEqual([
    { snapshotID: 'finished', shippedAtMs, paths: ['/files'], mark: ctx.mark, isUnfinished: false },
    { snapshotID: 'cut short', shippedAtMs, paths: ['/files'], mark: ctx.mark, isUnfinished: true },
    { snapshotID: 'foreign', shippedAtMs, paths: ['/photos'], mark: null, isUnfinished: false },
  ]);
});

test('it finishes a snapshot by taking its tag off', async () => {
  const ctx = setupTest();

  await ctx.open('writes').finishSnapshot('d2');

  expect(ctx.readArgs()).toStrictEqual(['tag --remove unfinished d2']);
});

test.each([
  ['a pack that its index no longer names', ['kept', 'gone'], true],
  ['only packs that its index names', ['kept', 'other'], false],
])('it says whether storage has leftovers when it holds %s', async (_name, stored, expected) => {
  const ctx = setupTest();

  ctx.end(
    { stdout: `${stored.join('\n')}\n` },
    { stdout: 'index-1\nindex-2\n' },
    { stdout: '{\n  "packs": [{ "id": "kept", "blobs": [] }]\n}' },
    { stdout: '{ "packs": [{ "id": "other", "blobs": [] }] }' },
  );

  const hasLeftovers = await ctx.open('writes').readHasLeftovers();

  expect({ hasLeftovers, args: ctx.readArgs() }).toStrictEqual({
    hasLeftovers: expected,
    args: ['list packs', 'list index', 'cat index index-1', 'cat index index-2'],
  });
});

test('it looks for leftovers with one command at a time', async () => {
  const running = { now: 0, most: 0 };

  const repository = openResticRepository({
    label: 'keys',
    settings: { address: '/shed/keys', password: 'open sesame' },
    resticPath: 'restic',
    storageEnv: {},
    access: 'writes',
    startRestic: async (call) => {
      running.now += 1;
      running.most = Math.max(running.most, running.now);

      await new Promise((resolve) => {
        setImmediate(resolve);
      });

      running.now -= 1;

      return {
        exitCode: 0,
        stdout: call.command.includes('cat') ? '{ "packs": [] }' : 'index-1\n',
        stderr: '',
      };
    },
  });

  await repository.readHasLeftovers();

  expect(running.most).toBe(1);
});

test('it fails on an index in a shape it does not know, rather than calling storage clean', async () => {
  const ctx = setupTest();

  ctx.end({ stdout: 'pack\n' }, { stdout: 'index-1\n' }, { stdout: '{}' });

  await expect(ctx.open('writes').readHasLeftovers()).rejects.toThrow(
    'restic gave an index of the data repository in an unknown shape',
  );
});

test('it prunes every byte that no snapshot holds', async () => {
  const ctx = setupTest();

  await ctx.open('writes').prune();

  expect(ctx.readArgs()).toStrictEqual(['prune --max-unused 0']);
});

test('it never removes the newest snapshot, whatever its time', async () => {
  const ctx = setupTest();
  const retention = { hourly: 24, daily: 7, weekly: 4, monthly: 6 };

  await ctx.open('writes').removeOldSnapshots(retention, ctx.mark);

  expect(ctx.readArgs()).toStrictEqual([
    'forget --group-by  --keep-hourly 24 --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --keep-tag publish-2 --prune',
  ]);
});

test('it refuses a repository whose password is wrong, rather than making another', async () => {
  const ctx = setupTest();

  ctx.end({ exitCode: 12, stderr: 'wrong password' });

  await expect(ctx.open('writes').readSnapshots()).rejects.toThrow('exited 12: wrong password');

  expect(ctx.readArgs()).toStrictEqual(['snapshots --json']);
});

test('it gives restic the password by its environment alone', async () => {
  const ctx = setupTest();

  await ctx.open('writes').check();

  expect(ctx.calls).toStrictEqual([
    {
      command: ['restic', '--no-cache', 'check', '--read-data'],
      env: {
        AWS_REGION: 'garden',
        AZURE_ACCOUNT_SAS: 'larkspur',
        SHED_TOKEN: 'shed.test',
        USER: 'backup',
        RESTIC_REPOSITORY: 'rest:https://sam:gate@shed.test/data',
        RESTIC_PASSWORD: 'open sesame',
      },
      stdinPath: null,
    },
  ]);
});

test("it keeps the password, the address and the storage's own secrets out of a failure", async () => {
  const ctx = setupTest();

  ctx.end({
    exitCode: 1,
    stderr:
      'cannot open rest:https://sam:gate@shed.test/data with open sesame and larkspur, tried https://sam:gate@mirror.test',
  });

  await expect(ctx.open('writes').check()).rejects.toThrow(
    'restic check in the data repository exited 1: cannot open <data repository> with <password> and <credential>, tried https://<credential>@mirror.test',
  );
});

test('it keeps the whole address out of a failure, and leaves the plain settings in', async () => {
  const ctx = setupTest();

  ctx.end({
    exitCode: 1,
    stderr: 'backup: no answer from rest:https://sam:gate@shed.test/data in garden',
  });

  await expect(ctx.open('writes').check()).rejects.toThrow(
    'exited 1: backup: no answer from <data repository> in garden',
  );
});

test('it lists and restores with no lock for a reader', async () => {
  const ctx = setupTest();
  const repository = ctx.open('reads');

  ctx.end({ stdout: '[]' });

  await repository.listSnapshots();
  await repository.restore('d1', '/files', '/to');
  await repository.restore('d1', '/set', '/to', 'nixie.db');

  expect(ctx.readArgs()).toStrictEqual([
    '--no-lock snapshots --json',
    '--no-lock restore d1:/files --target /to',
    '--no-lock restore d1:/set --target /to --include /nixie.db',
  ]);
});

test('it clears the lock that a killed job left, and tries once more', async () => {
  const ctx = setupTest();

  ctx.end({ exitCode: 11 });

  await ctx.open('writes').check();

  expect(ctx.readArgs()).toStrictEqual(['check --read-data', 'unlock', 'check --read-data']);
});

test('it removes the snapshot of a backup that could not read all of it, and fails', async () => {
  const ctx = setupTest();

  ctx.end({
    exitCode: 3,
    stdout: '{"message_type":"summary","snapshot_id":"half"}',
    stderr: 'a source file could not be read',
  });

  const writing = ctx.open('writes').writePaths(['/files'], ctx.mark);

  await expect(writing).rejects.toThrow('a source file could not be read');

  expect(ctx.readArgs()).toStrictEqual([
    'backup --json --quiet --host nixie --group-by host --tag publish-2 --tag seq-9 --tag copy-copy --tag set-4 --tag why-schedule --tag line-0-0-first --tag unfinished --exclude *.partial -- /files',
    'forget half --prune --max-unused 0',
  ]);
});
