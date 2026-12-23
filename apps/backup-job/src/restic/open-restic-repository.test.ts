import { expect, test } from 'bun:test';
import { openResticRepository } from './open-restic-repository.ts';
import type { ResticCall, ResticEnd } from './types.ts';

function setupTest() {
  const calls: ResticCall[] = [];
  const ends: Partial<ResticEnd>[] = [];

  const mark = {
    publish: 2,
    logSeq: 9,
    copyID: 'copy',
    lines: [{ lineID: 'first', fromSeq: 0 }],
  };

  const open = (access: 'reads' | 'writes') =>
    openResticRepository({
      label: 'data',
      settings: { address: 'rest:https://sam:gate@shed.test/data', password: 'open sesame' },
      resticPath: 'restic',
      storageEnv: { AWS_REGION: 'garden' },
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

test('it makes a repository that is missing', async () => {
  const ctx = setupTest();

  ctx.end({ exitCode: 10 });

  const listed = await ctx.open('writes').open();

  expect({ listed, args: ctx.readArgs() }).toStrictEqual({
    listed: [],
    args: ['snapshots --json', 'init'],
  });
});

test('it refuses a repository whose password is wrong, rather than making another', async () => {
  const ctx = setupTest();

  ctx.end({ exitCode: 12, stderr: 'wrong password' });

  await expect(ctx.open('writes').open()).rejects.toThrow('exited 12: wrong password');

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
        RESTIC_REPOSITORY: 'rest:https://sam:gate@shed.test/data',
        RESTIC_PASSWORD: 'open sesame',
      },
      stdinPath: null,
    },
  ]);
});

test('it keeps the password and the address out of a failure', async () => {
  const ctx = setupTest();

  ctx.end({
    exitCode: 1,
    stderr:
      'cannot open rest:https://sam:gate@shed.test/data with open sesame, tried https://sam:gate@mirror.test',
  });

  await expect(ctx.open('writes').check()).rejects.toThrow(
    'restic check in the data repository exited 1: cannot open <data repository> with <password>, tried https://<credential>@mirror.test',
  );
});

test('it lists and restores with no lock for a reader', async () => {
  const ctx = setupTest();
  const repository = ctx.open('reads');

  ctx.end({ stdout: '[]' });

  await repository.listSnapshots();
  await repository.restore('d1', '/files', '/to');

  expect(ctx.readArgs()).toStrictEqual([
    '--no-lock snapshots --json',
    '--no-lock restore d1:/files --target /to',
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
    'backup --json --quiet --host nixie --group-by host --tag publish-2 --tag seq-9 --tag copy-copy --tag line-0-0-first --exclude *.partial -- /files',
    'forget half --prune --max-unused 0',
  ]);
});
