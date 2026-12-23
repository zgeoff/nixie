import { expect, onTestFinished, test } from 'bun:test';
import { chmod, mkdtemp, readFile, readlink, rm, stat, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSandboxSpec } from '@heynixie/sandbox';
import { $ } from 'bun';
import { buildStubSandboxAdapter } from '../test-utils/build-stub-sandbox-adapter';
import {
  getFolderDisk,
  makeFolderExec,
  readDiskFiles,
  writeDiskFiles,
} from '../test-utils/make-folder-exec';
import { copyComputerFolder, findMismatch, parseFolderEntries } from './copy-computer-folder';

async function setupTest() {
  const root = await mkdtemp(join(tmpdir(), 'copy-folder-'));

  onTestFinished(async () => {
    // a test may leave a folder that forbids writing, which rm cannot empty
    await $`chmod -R u+w ${root}`.quiet();

    await rm(root, { recursive: true, force: true });
  });

  const lost: { path: string | null } = { path: null };

  const stub = buildStubSandboxAdapter(() => Promise.resolve(0), {
    exec: makeFolderExec(root, { loseWrite: (path) => path === lost.path }),
  });

  const createSandbox = (owner: string) =>
    stub.create(
      buildSandboxSpec({
        kind: 'computer',
        image: 'computer-image',
        owner,
        limits: { vcpus: 1, memoryMiB: 512, diskMiB: 8192 },
      }),
    );

  return {
    lost,
    root,
    execs: stub.execs,
    createEnds: async () => {
      const from = await createSandbox('old');
      const to = await createSandbox('new');

      return {
        from,
        fromEnv: { HOME: '/home/old' },
        to,
        toEnv: { HOME: '/home/new' },
        folder: 'profile' as const,
        fromFolder: join(getFolderDisk(root, from.id), 'home/old/profile'),
        toFolder: join(getFolderDisk(root, to.id), 'home/new/profile'),
      };
    },
  };
}

test('it copies the bytes and modes of the files, the modes of the folders and the symlinks', async () => {
  const ctx = await setupTest();
  const ends = await ctx.createEnds();

  await writeDiskFiles(ctx.root, ends.from.id, {
    '/home/old/profile/Default/Cookies': 'cookie-bytes',
    '/home/old/profile/bin/start.sh': '#!/bin/sh\necho hi\n',
    '/home/old/profile/secret': 'token',
    '/home/old/profile/empty': '',
  });

  await chmod(join(ends.fromFolder, 'bin/start.sh'), 0o755);
  await chmod(join(ends.fromFolder, 'secret'), 0o600);
  await symlink('Default/Cookies', join(ends.fromFolder, 'SingletonLock'));
  await chmod(join(ends.fromFolder, 'Default'), 0o700);
  await copyComputerFolder(ends);

  const names = ['Default', 'bin/start.sh', 'secret'];

  const stats = await Promise.all(names.map((name) => stat(join(ends.toFolder, name))));
  const empty = await stat(join(ends.toFolder, 'empty'));
  const cookies = await readFile(join(ends.toFolder, 'Default/Cookies'), 'utf8');
  const script = await readFile(join(ends.toFolder, 'bin/start.sh'), 'utf8');
  const link = await readlink(join(ends.toFolder, 'SingletonLock'));

  expect({
    cookies,
    script,
    emptyBytes: empty.size,
    link,
    modes: stats.map((entry) => (entry.mode & 0o7777).toString(8)),
  }).toStrictEqual({
    cookies: 'cookie-bytes',
    script: '#!/bin/sh\necho hi\n',
    emptyBytes: 0,
    link: 'Default/Cookies',
    modes: ['700', '755', '600'],
  });
});

test('it copies a file larger than the 64 MiB that one read of the old disk allows', async () => {
  const ctx = await setupTest();
  const ends = await ctx.createEnds();

  const big = new Uint8Array(64 * 1024 * 1024 + 4096);

  big.fill(7, big.length - 4096);
  big.fill(9, 1024 * 1024 - 8, 1024 * 1024 + 8);

  await writeDiskFiles(ctx.root, ends.from.id, { '/home/old/profile/History': big });
  await copyComputerFolder(ends);

  const read = await readFile(join(ends.toFolder, 'History'));

  const copied = new Uint8Array(read);

  expect(copied.byteLength).toBe(big.byteLength);
  expect(Buffer.compare(copied, big)).toBe(0);
});

test('it copies names with spaces, newlines, a leading dash, a backslash and more than 100 bytes', async () => {
  const ctx = await setupTest();
  const ends = await ctx.createEnds();

  const names = [
    'two words',
    'two\nlines',
    '-rf',
    '--checkpoint=1',
    String.raw`back\nslash`,
    `long-${'n'.repeat(150)}`,
  ];

  await writeDiskFiles(
    ctx.root,
    ends.from.id,
    Object.fromEntries(names.map((name) => [`/home/old/profile/${name}`, name])),
  );

  await copyComputerFolder(ends);

  const copied = await Promise.all(
    names.map((name) => readFile(join(ends.toFolder, name), 'utf8')),
  );

  expect(copied).toStrictEqual(names);
});

test('it copies names whose bytes are no text, in archives and in pieces', async () => {
  const ctx = await setupTest();
  const ends = await ctx.createEnds();

  // two names that decode to the same text, and a large file, which moves in pieces
  const script = [
    String.raw`printf raw > "$(printf 'a\377')"`,
    String.raw`printf rep > "$(printf 'a\357\277\275')"`,
    String.raw`head -c 2097152 /dev/zero > "$(printf 'big\376')"`,
  ].join(' && ');

  await writeDiskFiles(ctx.root, ends.from.id, { '/home/old/profile/plain': '' });

  await $`sh -c ${script}`.cwd(ends.fromFolder).quiet();

  await copyComputerFolder(ends);

  const listed = await $`find . -type f -printf '%P %s\n'`.cwd(ends.toFolder).quiet();

  expect(listed.stdout.toString('latin1').split('\n').toSorted()).toStrictEqual([
    '',
    'a\u{EF}\u{BF}\u{BD} 3',
    'a\u{FF} 3',
    'big\u{FE} 2097152',
    'plain 0',
  ]);
});

test('it copies what a folder that forbids writing holds, and keeps its mode', async () => {
  const ctx = await setupTest();
  const ends = await ctx.createEnds();

  await writeDiskFiles(ctx.root, ends.from.id, { '/home/old/profile/locked/inner/file': 'kept' });
  await chmod(join(ends.fromFolder, 'locked/inner'), 0o500);
  await chmod(join(ends.fromFolder, 'locked'), 0o500);
  await copyComputerFolder(ends);

  const file = await readFile(join(ends.toFolder, 'locked/inner/file'), 'utf8');
  const stats = await stat(join(ends.toFolder, 'locked/inner'));

  expect([file, (stats.mode & 0o7777).toString(8)]).toStrictEqual(['kept', '500']);
});

test('it copies files that pass the size of one archive in several of them', async () => {
  const ctx = await setupTest();
  const ends = await ctx.createEnds();

  const sizes = Array.from({ length: 5 }, (_, index) => 400_000 + index);

  await writeDiskFiles(
    ctx.root,
    ends.from.id,
    Object.fromEntries(
      sizes.map((size, index) => [`/home/old/profile/f${String(index)}`, 'x'.repeat(size)]),
    ),
  );

  const copied = await copyComputerFolder(ends);

  const archives = ctx.execs.filter((exec) => exec.command.argv.includes('--create'));

  expect({ copied, archives: archives.length }).toStrictEqual({
    copied: { files: 5, bytes: sizes.reduce((sum, size) => sum + size, 0) },
    archives: 3,
  });
});

test('it copies many small files and folders in few execs', async () => {
  const ctx = await setupTest();
  const ends = await ctx.createEnds();

  await writeDiskFiles(
    ctx.root,
    ends.from.id,
    Object.fromEntries(
      Array.from({ length: 600 }, (_, index) => [
        `/home/old/profile/d${String(index % 50)}/f${String(index)}`,
        'small',
      ]),
    ),
  );

  await copyComputerFolder(ends);

  // 4 pages of listing on each disk, and one exec each to clear, to make folders, to set their
  // modes, to archive and to extract
  expect(ctx.execs.length).toBeLessThanOrEqual(13);
});

test('it leaves the caches of the profile behind, and copies what else the browser keeps', async () => {
  const ctx = await setupTest();
  const ends = await ctx.createEnds();

  await writeDiskFiles(ctx.root, ends.from.id, {
    '/home/old/profile/Default/Cache/a': 'cache',
    '/home/old/profile/Default/Code Cache/js/b': 'cache',
    '/home/old/profile/Default/GPUCache/c': 'cache',
    '/home/old/profile/Default/DawnWebGPUCache/d': 'cache',
    '/home/old/profile/Default/DawnGraphiteCache/e': 'cache',
    '/home/old/profile/Default/Service Worker/sw': 'kept',
    '/home/old/profile/Profile 1/Cache/f': 'kept',
  });

  await copyComputerFolder(ends);

  const disk = await readDiskFiles(ctx.root, ends.to.id);

  expect(disk).toIncludeSameMembers([
    ['/home/new/profile/Default/Service Worker/sw', 'kept'],
    ['/home/new/profile/Profile 1/Cache/f', 'kept'],
  ]);
});

test('it copies a folder of the files that shares the name of a cache', async () => {
  const ctx = await setupTest();
  const ends = await ctx.createEnds();

  await writeDiskFiles(ctx.root, ends.from.id, { '/home/old/files/Default/Cache/a': 'mine' });
  await copyComputerFolder({ ...ends, folder: 'files' });

  const disk = await readDiskFiles(ctx.root, ends.to.id);

  expect(disk).toStrictEqual([['/home/new/files/Default/Cache/a', 'mine']]);
});

test('it stops between its steps once its signal aborts', async () => {
  const ctx = await setupTest();
  const ends = await ctx.createEnds();

  await writeDiskFiles(ctx.root, ends.from.id, { '/home/old/profile/Cookies': 'cookie-bytes' });

  const copy = copyComputerFolder({ ...ends, signal: AbortSignal.abort() });

  await expect(copy).rejects.toThrow();

  expect(ctx.execs).toStrictEqual([]);
});

test('it copies a folder of more files than one listing holds', async () => {
  const ctx = await setupTest();
  const ends = await ctx.createEnds();

  await writeDiskFiles(
    ctx.root,
    ends.from.id,
    Object.fromEntries(
      Array.from({ length: 5 }, (_, index) => [
        `/home/old/profile/cache/f${String(index)}`,
        String(index),
      ]),
    ),
  );

  await copyComputerFolder(ends, { pageEntries: 2 });

  const last = await readFile(join(ends.toFolder, 'cache/f4'), 'utf8');

  expect(last).toBe('4');
});

test('it throws and keeps the old disk when a file did not reach the new disk', async () => {
  const ctx = await setupTest();
  const ends = await ctx.createEnds();

  await writeDiskFiles(ctx.root, ends.from.id, {
    '/home/old/profile/Default/Cookies': 'cookie-bytes',
    '/home/old/profile/Local State': '{"sign":"in"}',
  });

  ctx.lost.path = 'home/new/profile/Local State';

  await expect(copyComputerFolder(ends)).rejects.toThrow(/Local State is missing/u);

  const kept = await readFile(join(ends.fromFolder, 'Local State'), 'utf8');

  expect(kept).toBe('{"sign":"in"}');
});

test('it clears what an earlier failed copy left in the new folder', async () => {
  const ctx = await setupTest();
  const ends = await ctx.createEnds();

  await writeDiskFiles(ctx.root, ends.from.id, { '/home/old/profile/Cookies': 'cookie-bytes' });
  await writeDiskFiles(ctx.root, ends.to.id, { '/home/new/profile/Half': 'part' });
  await copyComputerFolder(ends);

  const isLeftover = await Bun.file(join(ends.toFolder, 'Half')).exists();

  expect(isLeftover).toBe(false);
});

test('it copies a folder the old disk does not have as an empty one', async () => {
  const ctx = await setupTest();
  const ends = await ctx.createEnds();

  await copyComputerFolder(ends);

  const folder = await stat(ends.toFolder);

  expect(folder.isDirectory()).toBe(true);
});

test('#findMismatch names an entry that differs in its mode', () => {
  const old = parseFolderEntries('f\u0000644\u00005\u0000\u0000a\u0000');
  const held = parseFolderEntries('f\u0000600\u00005\u0000\u0000a\u0000');

  expect(findMismatch(old, held)).toBe('a has other contents or permissions');
});

test('#findMismatch names an entry the new folder holds and the old one lacks', () => {
  const old = parseFolderEntries('');
  const held = parseFolderEntries('l\u0000777\u00000\u0000x\u0000link\u0000');

  expect(findMismatch(old, held)).toBe('link is extra');
});

test('#parseFolderEntries reads each kind, with bytes only for a file', () => {
  const entries = parseFolderEntries(
    'd\u0000700\u00004096\u0000\u0000dir\u0000l\u0000777\u00003\u0000dir\u0000ln\u0000',
  );

  expect(entries).toStrictEqual([
    { kind: 'dir', mode: '700', bytes: 0, target: '', path: 'dir' },
    { kind: 'link', mode: '777', bytes: 0, target: 'dir', path: 'ln' },
  ]);
});
