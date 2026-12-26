import { expect, onTestFinished, test } from 'bun:test';
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { $ } from 'bun';
import { EXEC_OUTPUT_LIMIT_BYTES } from '../constants.ts';
import { readStreamOutput } from '../exec/read-stream-output.ts';
import type { Guest, RunSpec } from '../types.ts';
import { copyFolder } from './copy-folder.ts';

// Two sandboxes that run each command for real, each with a folder of the host as its root.
async function setupTest() {
  const root = await mkdtemp(join(tmpdir(), 'copy-folder-'));

  onTestFinished(async () => {
    // a test may leave a folder that forbids writing or reading, which rm cannot empty
    await $`chmod -R u+rwX ${root}`.quiet();

    await rm(root, { recursive: true, force: true });
  });

  const commands: RunSpec[] = [];

  // Removes a path from the new disk after each extract, as a write that never arrived.
  const lost: { path: string | null } = { path: null };

  // Searched before the host's own, so a test can put a broken command in it.
  const programs = join(root, 'programs');

  const createGuest = (disk: string): Pick<Guest, 'exec'> => ({
    exec: async (command, signal) => {
      commands.push(command);

      const stdin = new Uint8Array(command.stdin ?? []);

      const child = Bun.spawn([...command.argv], {
        cwd: join(disk, command.cwd ?? '/'),
        env: { ...process.env, PATH: `${programs}:${String(process.env['PATH'])}` },
        stdin: new Blob([stdin]),
        stdout: 'pipe',
        stderr: 'pipe',
        ...(signal === undefined ? {} : { signal }),
      });

      const [stdout, stderr, code] = await Promise.all([
        readStreamOutput(child.stdout, EXEC_OUTPUT_LIMIT_BYTES),
        readStreamOutput(child.stderr, EXEC_OUTPUT_LIMIT_BYTES),
        child.exited,
      ]);

      if (lost.path !== null && command.argv.includes('--extract')) {
        await rm(join(disk, lost.path));
      }

      return { code, signal: null, stdout, stderr, durationMs: 0 };
    },
  });

  const oldDisk = join(root, 'old');
  const newDisk = join(root, 'new');

  await mkdir(programs);
  await mkdir(oldDisk);
  await mkdir(newDisk);

  return {
    commands,
    lost,
    oldFolder: join(oldDisk, 'home/old/desk'),
    newFolder: join(newDisk, 'home/new/desk'),
    ends: {
      from: createGuest(oldDisk),
      source: '/home/old/desk',
      to: createGuest(newDisk),
      target: '/home/new/desk',
    },
    writeFiles: async (folder: string, files: Readonly<Record<string, string | Uint8Array>>) => {
      for (const [path, content] of Object.entries(files)) {
        await mkdir(dirname(join(folder, path)), { recursive: true });
        await writeFile(join(folder, path), content);
      }
    },
    listFiles: async (folder: string) => {
      const listed = await $`find . -type f -printf '%P\n'`.cwd(folder).quiet().text();

      return listed.trim().split('\n').toSorted();
    },
    breakCommand: async (name: string) => {
      await writeFile(join(programs, name), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    },
    readMode: async (path: string) => {
      const found = await stat(path);

      return (found.mode & 0o7777).toString(8);
    },
  };
}

test('it copies the bytes and modes of the files, the modes of the folders and the symlinks', async () => {
  const ctx = await setupTest();

  await ctx.writeFiles(ctx.oldFolder, {
    'plans/beds': 'four raised beds',
    'bin/water.sh': '#!/bin/sh\necho drip\n',
    secret: 'token',
    empty: '',
  });

  await chmod(join(ctx.oldFolder, 'bin/water.sh'), 0o755);
  await chmod(join(ctx.oldFolder, 'secret'), 0o600);
  await symlink('plans/beds', join(ctx.oldFolder, 'latest'));
  await chmod(join(ctx.oldFolder, 'plans'), 0o700);

  const copied = await copyFolder(ctx.ends);
  const files = await ctx.listFiles(ctx.newFolder);
  const beds = await readFile(join(ctx.newFolder, 'plans/beds'), 'utf8');
  const script = await readFile(join(ctx.newFolder, 'bin/water.sh'), 'utf8');
  const empty = await readFile(join(ctx.newFolder, 'empty'), 'utf8');
  const link = await readlink(join(ctx.newFolder, 'latest'));

  const modes = await Promise.all(
    ['plans', 'bin/water.sh', 'secret'].map((name) => ctx.readMode(join(ctx.newFolder, name))),
  );

  expect({ copied, files, beds, script, empty, link, modes }).toStrictEqual({
    copied: { files: 4, bytes: 41 },
    files: ['bin/water.sh', 'empty', 'plans/beds', 'secret'],
    beds: 'four raised beds',
    script: '#!/bin/sh\necho drip\n',
    empty: '',
    link: 'plans/beds',
    modes: ['700', '755', '600'],
  });
});

test('it copies a file larger than one exec returns, piece by piece, with its mode', async () => {
  const ctx = await setupTest();

  const big = new Uint8Array(2 * 1024 * 1024 + 4096);

  big.fill(7, big.length - 4096);
  big.fill(9, 1024 * 1024 - 8, 1024 * 1024 + 8);

  await ctx.writeFiles(ctx.oldFolder, { history: big });

  await chmod(join(ctx.oldFolder, 'history'), 0o400);
  await copyFolder(ctx.ends);

  const copied = await readFile(join(ctx.newFolder, 'history'));
  const mode = await ctx.readMode(join(ctx.newFolder, 'history'));

  expect({ isSame: Buffer.compare(copied, big) === 0, mode }).toStrictEqual({
    isSame: true,
    mode: '400',
  });
});

test('it copies names with spaces, newlines, a leading dash, a backslash and more than 100 bytes', async () => {
  const ctx = await setupTest();

  const names = [
    'two words',
    'two\nlines',
    '-rf',
    '--checkpoint=1',
    String.raw`back\nslash`,
    `long-${'n'.repeat(150)}`,
  ];

  await ctx.writeFiles(ctx.oldFolder, Object.fromEntries(names.map((name) => [name, name])));

  await copyFolder(ctx.ends);

  const copied = await Promise.all(
    names.map((name) => readFile(join(ctx.newFolder, name), 'utf8')),
  );

  expect(copied).toStrictEqual(names);
});

test('it copies names whose bytes are no text, in archives and in pieces', async () => {
  const ctx = await setupTest();

  // two names that decode to the same text, and a large file, which moves in pieces
  const script = [
    String.raw`printf raw > "$(printf 'a\377')"`,
    String.raw`printf rep > "$(printf 'a\357\277\275')"`,
    String.raw`head -c 2097152 /dev/zero > "$(printf 'big\376')"`,
  ].join(' && ');

  await ctx.writeFiles(ctx.oldFolder, { plain: '' });
  await $`sh -c ${script}`.cwd(ctx.oldFolder).quiet();

  await copyFolder(ctx.ends);

  const listed = await $`find . -type f -printf '%P %s\n'`.cwd(ctx.newFolder).quiet();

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

  await ctx.writeFiles(ctx.oldFolder, { 'locked/inner/file': 'kept' });

  await chmod(join(ctx.oldFolder, 'locked/inner'), 0o500);
  await chmod(join(ctx.oldFolder, 'locked'), 0o500);
  await copyFolder(ctx.ends);

  const file = await readFile(join(ctx.newFolder, 'locked/inner/file'), 'utf8');
  const mode = await ctx.readMode(join(ctx.newFolder, 'locked/inner'));

  expect({ file, mode }).toStrictEqual({ file: 'kept', mode: '500' });
});

test('it copies files that pass the size of one archive in several of them', async () => {
  const ctx = await setupTest();

  const names = ['a', 'b', 'c', 'd', 'e'];

  await ctx.writeFiles(
    ctx.oldFolder,
    Object.fromEntries(names.map((name) => [name, 'x'.repeat(400_000)])),
  );

  const copied = await copyFolder(ctx.ends);

  const archives = ctx.commands.filter((command) => command.argv.includes('--create'));

  expect({ copied, archives: archives.length }).toStrictEqual({
    copied: { files: 5, bytes: 2_000_000 },
    archives: 3,
  });
});

test('it copies 600 small files in 50 folders in 13 commands', async () => {
  const ctx = await setupTest();

  await ctx.writeFiles(
    ctx.oldFolder,
    Object.fromEntries(
      Array.from({ length: 600 }, (_, index) => [
        `d${String(index % 50)}/f${String(index)}`,
        'small',
      ]),
    ),
  );

  await copyFolder(ctx.ends);

  // 4 pages of listing on each disk, and one each to clear, to make folders, to set their modes, to
  // archive and to extract
  expect(ctx.commands).toHaveLength(13);
});

test('it leaves the skipped paths behind, and copies those that only share a name', async () => {
  const ctx = await setupTest();

  await ctx.writeFiles(ctx.oldFolder, {
    'main/Cache/a': 'cache',
    'main/Code Cache/js/b': 'cache',
    'main/[x]*/c': 'cache',
    'main/x1/d': 'kept',
    'main/notes\n/g': 'cache',
    'main/notes/h': 'kept',
    'main/work/e': 'kept',
    'other/Cache/f': 'kept',
  });

  await copyFolder(ctx.ends, {
    skipped: ['main/Cache', 'main/Code Cache', 'main/[x]*', 'main/notes\n'],
  });

  const files = await ctx.listFiles(ctx.newFolder);

  expect(files).toStrictEqual(['main/notes/h', 'main/work/e', 'main/x1/d', 'other/Cache/f']);
});

test('it runs no command once its signal has aborted', async () => {
  const ctx = await setupTest();

  const copying = copyFolder({ ...ctx.ends, signal: AbortSignal.abort() });

  await expect(copying).rejects.toThrow();

  expect(ctx.commands).toStrictEqual([]);
});

test('it copies a folder of more files than one listing holds', async () => {
  const ctx = await setupTest();

  await ctx.writeFiles(ctx.oldFolder, { bean: '1', beet: '2', leek: '3', pea: '4', rye: '5' });

  await copyFolder(ctx.ends, { pageEntries: 2 });

  const files = await ctx.listFiles(ctx.newFolder);
  const last = await readFile(join(ctx.newFolder, 'rye'), 'utf8');

  expect({ files, last }).toStrictEqual({
    files: ['bean', 'beet', 'leek', 'pea', 'rye'],
    last: '5',
  });
});

test('it throws and keeps the old disk when a file did not reach the new disk', async () => {
  const ctx = await setupTest();

  await ctx.writeFiles(ctx.oldFolder, { 'plans/beds': 'four raised beds', 'seed list': 'peas' });

  ctx.lost.path = 'home/new/desk/seed list';

  await expect(copyFolder(ctx.ends)).rejects.toThrow(
    'the new disk differs from the old one in /home/new/desk: seed list is missing',
  );

  const beds = await readFile(join(ctx.oldFolder, 'plans/beds'), 'utf8');
  const seeds = await readFile(join(ctx.oldFolder, 'seed list'), 'utf8');

  expect({ beds, seeds }).toStrictEqual({ beds: 'four raised beds', seeds: 'peas' });
});

test('it clears what an earlier failed copy left in the new folder', async () => {
  const ctx = await setupTest();

  await ctx.writeFiles(ctx.oldFolder, { beds: 'four raised beds' });
  await ctx.writeFiles(ctx.newFolder, { half: 'part' });

  await copyFolder(ctx.ends);

  const files = await ctx.listFiles(ctx.newFolder);

  expect(files).toStrictEqual(['beds']);
});

test('it makes an empty folder for one the old disk lacks, and clears nothing', async () => {
  const ctx = await setupTest();

  await ctx.writeFiles(ctx.newFolder, { beds: 'from another disk' });

  const copied = await copyFolder(ctx.ends);
  const files = await ctx.listFiles(ctx.newFolder);

  expect({ copied, files }).toStrictEqual({ copied: { files: 0, bytes: 0 }, files: ['beds'] });
});

test('it throws and writes nothing when it can read only a part of the old folder', async () => {
  const ctx = await setupTest();

  await ctx.writeFiles(ctx.oldFolder, { beds: 'four raised beds', 'locked/seeds': 'peas' });
  await ctx.writeFiles(ctx.newFolder, { kept: 'as it was' });

  await chmod(join(ctx.oldFolder, 'locked'), 0o000);

  await expect(copyFolder(ctx.ends)).rejects.toThrow('a step of the folder copy failed');

  const files = await ctx.listFiles(ctx.newFolder);

  expect(files).toStrictEqual(['kept']);
});

test.each([{ path: '/' }, { path: '/.' }, { path: 'home/desk' }, { path: '/home/../etc' }])(
  'it refuses to copy into $path, and runs no command',
  async (row) => {
    const ctx = await setupTest();

    await expect(copyFolder({ ...ctx.ends, target: row.path })).rejects.toThrow(
      'needs an absolute path below the root',
    );

    expect(ctx.commands).toStrictEqual([]);
  },
);

test.each([{ command: 'tail' }, { command: 'head' }])(
  'it throws, and takes no folder for an empty one, when $command fails in a listing',
  async (row) => {
    const ctx = await setupTest();

    await ctx.writeFiles(ctx.oldFolder, { beds: 'four raised beds' });
    await ctx.breakCommand(row.command);

    await expect(copyFolder(ctx.ends)).rejects.toThrow('a step of the folder copy failed');
  },
);
