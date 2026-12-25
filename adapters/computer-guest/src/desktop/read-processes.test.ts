import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readProcesses } from './read-processes.ts';

async function setupTest() {
  const procFolder = await mkdtemp(join(tmpdir(), 'read-processes-'));

  onTestFinished(() => rm(procFolder, { recursive: true, force: true }));

  return {
    procFolder,
    writeProcess: async (pid: string, status: string, commandLine: string) => {
      await mkdir(join(procFolder, pid));
      await writeFile(join(procFolder, pid, 'status'), status);
      await writeFile(join(procFolder, pid, 'cmdline'), commandLine);
    },
  };
}

test('it reads the account and the arguments of each process', async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.procFolder, 'sys'));

  await ctx.writeProcess(
    '41',
    'Name:\tkettle\nState:\tS (sleeping)\nUid:\t1003\t1003\t1003\t1003\n',
    'kettle\0--boil\0\0',
  );

  const processes = await readProcesses(ctx.procFolder);

  expect(processes).toStrictEqual([{ pid: 41, uid: 1003, argv: ['kettle', '--boil', ''] }]);
});

test('it leaves out a zombie', async () => {
  const ctx = await setupTest();

  await ctx.writeProcess(
    '42',
    'Name:\tkettle\nState:\tZ (zombie)\nUid:\t0\t0\t0\t0\nThreads:\t1\n',
    '',
  );

  const processes = await readProcesses(ctx.procFolder);

  expect(processes).toStrictEqual([]);
});

test('it lists a process whose first thread ended while others run', async () => {
  const ctx = await setupTest();

  await ctx.writeProcess(
    '44',
    'Name:\tkettle\nState:\tZ (zombie)\nUid:\t1002\t1002\t1002\t1002\nThreads:\t2\n',
    '',
  );

  const processes = await readProcesses(ctx.procFolder);

  expect(processes).toStrictEqual([{ pid: 44, uid: 1002, argv: [] }]);
});

test('it leaves out a process that ended before its files were read', async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.procFolder, '43'));

  const processes = await readProcesses(ctx.procFolder);

  expect(processes).toStrictEqual([]);
});
