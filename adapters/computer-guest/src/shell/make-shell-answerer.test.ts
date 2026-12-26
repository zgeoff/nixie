import { expect, onTestFinished, test } from 'bun:test';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemClock } from '@zgeoff/std';
import type { ShellAsk } from './make-shell-answerer.ts';
import { makeShellAnswerer } from './make-shell-answerer.ts';

async function setupTest(around: readonly string[] = []) {
  const made = await mkdtemp(join(tmpdir(), 'shell-files-'));
  const base = await realpath(made);

  onTestFinished(() => rm(base, { recursive: true, force: true }));

  const root = join(base, 'files');

  await mkdir(root);

  const wrapped: string[][] = [];

  const answerer = makeShellAnswerer({
    root,
    baseEnv: { PATH: process.env['PATH'] ?? '' },
    account: {
      wrap: (argv) => {
        wrapped.push([...argv]);

        return [...around, ...argv];
      },
    },
    bridge: { script: 'bridge.js', socketPath: 'proxy.sock' },
    clock: systemClock,
  });

  return {
    base,
    root,
    wrapped,
    answer: (ask: ShellAsk) => answerer.answer(ask, new AbortController().signal),
    writeDownload: answerer.writeDownload,
  };
}

test('it writes a file with its folders through the terminal account', async () => {
  const ctx = await setupTest();

  const reply = await ctx.answer({
    kind: 'write-file',
    path: '~/files/beds/north.txt',
    text: 'kale',
  });

  const text = await readFile(join(ctx.root, 'beds/north.txt'), 'utf8');

  expect(reply).toStrictEqual({ kind: 'done' });
  expect(text).toBe('kale');
  expect(ctx.wrapped).toHaveLength(1);
});

test('it reads a file through the terminal account', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'notes.md'), 'high at six');

  const reply = await ctx.answer({ kind: 'read-file', path: 'notes.md', maxBytes: 11 });

  expect(reply).toStrictEqual({
    kind: 'file',
    base64: Buffer.from('high at six').toString('base64'),
  });

  expect(ctx.wrapped).toHaveLength(1);
});

test('it reads no file past the size that nixie takes', async () => {
  const ctx = await setupTest();

  await writeFile(join(ctx.root, 'notes.md'), 'high at six');

  const reply = await ctx.answer({ kind: 'read-file', path: 'notes.md', maxBytes: 10 });

  expect(reply).toMatchObject({ kind: 'stopped', reason: 'too-large' });
});

test('it says that a file is missing, and that a folder is no file', async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.root, 'beds'));

  const replies = [
    await ctx.answer({ kind: 'read-file', path: 'none.md', maxBytes: 10 }),
    await ctx.answer({ kind: 'read-file', path: 'beds', maxBytes: 10 }),
  ];

  expect(replies).toMatchObject([{ reason: 'missing' }, { reason: 'missing' }]);
});

test.each([
  '../outside.txt',
  '/etc/passwd',
  '~/files/../outside.txt',
  'beds/../../outside.txt',
  'link.txt',
  'linked/outside.txt',
])('it reads and writes nothing at %s, which leaves the folder', async (path) => {
  const ctx = await setupTest();

  await writeFile(join(ctx.base, 'outside.txt'), 'held');
  await symlink(join(ctx.base, 'outside.txt'), join(ctx.root, 'link.txt'));
  await symlink(ctx.base, join(ctx.root, 'linked'));

  const replies = [
    await ctx.answer({ kind: 'read-file', path, maxBytes: 100 }),
    await ctx.answer({ kind: 'write-file', path, text: 'changed' }),
  ];

  const text = await readFile(join(ctx.base, 'outside.txt'), 'utf8');

  expect(replies).toMatchObject([{ reason: 'outside' }, { reason: 'outside' }]);
  expect(text).toBe('held');
  expect(ctx.wrapped).toStrictEqual([]);
});

test('it replaces an earlier download of the same name', async () => {
  const ctx = await setupTest();

  await ctx.writeDownload('list.txt', Buffer.from('the first list'));

  const written = await ctx.writeDownload('list.txt', Buffer.from('second'));
  const names = await readdir(join(ctx.root, 'downloads'));
  const text = await readFile(join(ctx.root, 'downloads/list.txt'), 'utf8');

  expect({ written, names, text }).toStrictEqual({
    written: { kind: 'written', path: 'downloads/list.txt' },
    names: ['list.txt'],
    text: 'second',
  });
});

test('it keeps the earlier download when the next one of its name is cut off', async () => {
  // the shell stops a write past 1 KiB
  const ctx = await setupTest(['sh', '-c', 'ulimit -f 2; exec "$@"', 'sh']);

  await ctx.writeDownload('list.txt', Buffer.from('the first list'));

  const written = await ctx.writeDownload('list.txt', Buffer.from('second'.repeat(1000)));
  const names = await readdir(join(ctx.root, 'downloads'));
  const text = await readFile(join(ctx.root, 'downloads/list.txt'), 'utf8');

  expect({ written, names, text }).toStrictEqual({
    written: { kind: 'failed', reason: 'failed' },
    names: ['list.txt'],
    text: 'the first list',
  });
});

test('it removes a download that nixie does not keep, and no other file', async () => {
  const ctx = await setupTest();

  await ctx.writeDownload('list.txt', Buffer.from('coral'));

  await writeFile(join(ctx.root, 'notes.txt'), 'held');

  const replies = [
    await ctx.answer({ kind: 'discard-download', path: 'downloads/list.txt' }),
    await ctx.answer({ kind: 'discard-download', path: 'notes.txt' }),
  ];

  const names = await readdir(ctx.root, { recursive: true });

  expect(replies).toMatchObject([{ kind: 'done' }, { kind: 'stopped', reason: 'outside' }]);
  expect(names).toIncludeSameMembers(['downloads', 'notes.txt']);
});

test('it puts a download in the place of a link, and leaves the file that the link names', async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.root, 'downloads'));
  await writeFile(join(ctx.base, 'planted.txt'), 'held');
  await symlink(join(ctx.base, 'planted.txt'), join(ctx.root, 'downloads/list.txt'));

  const written = await ctx.writeDownload('list.txt', Buffer.from('second'));
  const planted = await readFile(join(ctx.base, 'planted.txt'), 'utf8');
  const text = await readFile(join(ctx.root, 'downloads/list.txt'), 'utf8');

  expect({ written, planted, text }).toStrictEqual({
    written: { kind: 'written', path: 'downloads/list.txt' },
    planted: 'held',
    text: 'second',
  });
});

test('it saves no download through a folder that leaves the files', async () => {
  const ctx = await setupTest();

  await symlink(ctx.base, join(ctx.root, 'downloads'));

  const written = await ctx.writeDownload('list.txt', Buffer.from('second'));

  expect(written).toStrictEqual({ kind: 'failed', reason: 'failed' });
  expect(ctx.wrapped).toStrictEqual([]);
});

test('it says that a download whose name is too long was not saved', async () => {
  const ctx = await setupTest();
  const written = await ctx.writeDownload('a'.repeat(300), Buffer.from('second'));

  expect(written).toStrictEqual({ kind: 'failed', reason: 'failed' });
  expect(ctx.wrapped).toHaveLength(1);
});
