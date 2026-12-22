import { expect, onTestFinished, test } from 'bun:test';
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { open } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import invariant from 'tiny-invariant';
import { listSteps } from './test-utils/list-steps.ts';
import { readTableRows } from './test-utils/read-table-rows.ts';
import { writeExportFile } from './write-export-file.ts';
import type { CreateNewFile } from './write-export-file.ts';

type Row = readonly (string | number | null)[];

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'export-file-'));

  onTestFinished(() => {
    chmodSync(folder, 0o700);
    rmSync(folder, { recursive: true, force: true });
  });

  const path = join(folder, 'beds.db');

  return {
    folder,
    path,
    write: (
      steps: readonly (Row | (() => void))[],
      signal = new AbortController().signal,
      createNewFile?: CreateNewFile,
    ) =>
      writeExportFile(
        {
          path,
          table: 'beds',
          columns: [
            { name: 'id', type: 'integer' },
            { name: 'name', type: 'text' },
          ],
          rows: listSteps(steps),
          signal,
        },
        createNewFile,
      ),
    readNames: () => readdirSync(folder).toSorted(),
  };
}

test('it writes every row into a table of a new file, and leaves nothing beside it', async () => {
  const ctx = setupTest();

  const result = await ctx.write([
    [1, 'north'],
    [2, null],
  ]);

  expect({
    result,
    rows: readTableRows(ctx.path, 'beds'),
    names: ctx.readNames(),
  }).toStrictEqual({
    result: { kind: 'written', remove: expect.any(Function) },
    rows: [
      { id: 1, name: 'north' },
      { id: 2, name: null },
    ],
    names: ['beds.db'],
  });
});

test.each([
  ['lets everyone read', 0o000],
  ['takes the owner write away', 0o200],
])(
  'it makes a file only its owner reads and writes under a umask that %s',
  async (_case, umask) => {
    const ctx = setupTest();
    const previous = process.umask(umask);

    onTestFinished(() => {
      process.umask(previous);
    });

    await ctx.write([[1, 'north']]);

    expect(statSync(ctx.path).mode & 0o777).toBe(0o600);
  },
);

test('it builds the file under its .partial name, readable by its owner only', async () => {
  const ctx = setupTest();
  const seen: unknown[] = [];

  await ctx.write([
    () => {
      seen.push({ names: ctx.readNames(), mode: statSync(`${ctx.path}.partial`).mode & 0o777 });
    },
    [1, 'north'],
    () => {
      seen.push({ names: ctx.readNames(), mode: statSync(`${ctx.path}.partial`).mode & 0o777 });
    },
  ]);

  expect(seen).toStrictEqual([
    { names: ['beds.db.partial'], mode: 0o600 },
    { names: ['beds.db.partial'], mode: 0o600 },
  ]);
});

test('it refuses a path that holds a file, and leaves the file as it was', async () => {
  const ctx = setupTest();

  writeFileSync(ctx.path, 'precious');

  const result = await ctx.write([[1, 'north']]);

  expect({ result, text: readFileSync(ctx.path, 'utf8'), names: ctx.readNames() }).toStrictEqual({
    result: { kind: 'path-exists', path: ctx.path },
    text: 'precious',
    names: ['beds.db'],
  });
});

test('it refuses a link that points at nothing, and leaves the link as it was', async () => {
  const ctx = setupTest();

  symlinkSync(join(ctx.folder, 'absent'), ctx.path);

  const result = await ctx.write([[1, 'north']]);

  expect({ result, target: readlinkSync(ctx.path), names: ctx.readNames() }).toStrictEqual({
    result: { kind: 'path-exists', path: ctx.path },
    target: join(ctx.folder, 'absent'),
    names: ['beds.db'],
  });
});

test('it never replaces a file that appears at the path while it writes', async () => {
  const ctx = setupTest();

  const result = await ctx.write([
    [1, 'north'],
    () => {
      writeFileSync(ctx.path, 'precious');
    },
  ]);

  expect({ result, text: readFileSync(ctx.path, 'utf8'), names: ctx.readNames() }).toStrictEqual({
    result: { kind: 'path-exists', path: ctx.path },
    text: 'precious',
    names: ['beds.db'],
  });
});

test('it refuses while another .partial is there, and leaves it as it was', async () => {
  const ctx = setupTest();

  writeFileSync(`${ctx.path}.partial`, 'half');

  const result = await ctx.write([[1, 'north']]);

  expect({
    result,
    text: readFileSync(`${ctx.path}.partial`, 'utf8'),
    names: ctx.readNames(),
  }).toStrictEqual({
    result: { kind: 'path-exists', path: `${ctx.path}.partial` },
    text: 'half',
    names: ['beds.db.partial'],
  });
});

test('it says why it cannot write into a folder that takes no new file', async () => {
  const ctx = setupTest();

  chmodSync(ctx.folder, 0o500);

  const result = await ctx.write([[1, 'north']]);

  expect(result).toStrictEqual({
    kind: 'unwritable',
    detail: expect.stringContaining('EACCES'),
  });
});

test.each([
  ['its mode cannot be set', { chmod: () => Promise.reject(new Error('EIO: chmod')) }],
  ['it cannot be closed', { close: () => Promise.reject(new Error('EIO: close')) }],
])('it leaves no .partial that blocks a retry when, once made, %s', async (_case, failing) => {
  const ctx = setupTest();

  const result = await ctx.write([[1, 'north']], undefined, async (path, flags, mode) => {
    const file = await open(path, flags, mode);

    onTestFinished(() => file.close());

    return { chmod: () => file.chmod(mode), close: () => Promise.resolve(), ...failing };
  });

  expect({ result, names: ctx.readNames() }).toStrictEqual({
    result: { kind: 'unwritable', detail: expect.stringContaining('EIO') },
    names: [],
  });
});

test('it says why a row does not fit the table, and leaves no file', async () => {
  const ctx = setupTest();

  const result = await ctx.write([
    [1, 'north'],
    [1, 'south'],
  ]);

  expect({ result, names: ctx.readNames() }).toStrictEqual({
    result: { kind: 'unwritable', detail: expect.stringContaining('UNIQUE') },
    names: [],
  });
});

test('it throws the error of the rows as it is, and leaves no file', async () => {
  const ctx = setupTest();

  const failure = new Error('the log went away');

  const write = ctx.write([
    [1, 'north'],
    () => {
      throw failure;
    },
  ]);

  await Promise.allSettled([write]);

  await expect(write).rejects.toBe(failure);

  expect(ctx.readNames()).toStrictEqual([]);
});

test('it removes the file it wrote when the caller asks', async () => {
  const ctx = setupTest();

  const result = await ctx.write([[1, 'north']]);

  invariant(result.kind === 'written', `the write ended ${result.kind}`);

  result.remove();

  expect(ctx.readNames()).toStrictEqual([]);
});

test('it leaves a file that took the place of the one it wrote', async () => {
  const ctx = setupTest();

  const result = await ctx.write([[1, 'north']]);

  invariant(result.kind === 'written', `the write ended ${result.kind}`);
  rmSync(ctx.path);
  writeFileSync(ctx.path, 'precious');

  result.remove();

  expect(readFileSync(ctx.path, 'utf8')).toBe('precious');
});

test('it leaves no file when it is aborted after its last row', async () => {
  const ctx = setupTest();

  const controller = new AbortController();

  const write = ctx.write(
    [
      [1, 'north'],
      () => {
        controller.abort();
      },
    ],
    controller.signal,
  );

  await Promise.allSettled([write]);

  await expect(write).toReject();

  expect(ctx.readNames()).toStrictEqual([]);
});
