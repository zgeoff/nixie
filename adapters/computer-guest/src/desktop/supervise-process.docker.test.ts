import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { waitFor } from '@zgeoff/testing';
import type { ProcessSupervision } from './supervise-process.ts';
import { superviseProcess } from './supervise-process.ts';

async function setupTest(restoreFolder: ProcessSupervision['restoreFolder']) {
  const created = await mkdtemp(join(tmpdir(), 'supervise-process-'));
  const folder = await realpath(created);

  const filesFolder = join(folder, 'files');
  const startsPath = join(folder, 'starts');
  const lines: string[] = [];

  const supervision: ProcessSupervision = {
    running: new Set(),
    isStopped: false,
    log: (line) => {
      lines.push(line);
    },
    restoreFolder,
  };

  const supervising = superviseProcess(
    {
      name: 'terminal',
      argv: ['sh', '-c', 'pwd >> "$STARTS"'],
      env: { PATH: process.env['PATH'] ?? '', STARTS: startsPath },
      cwd: filesFolder,
      isSupervised: true,
      stderr: 'ignore',
    },
    supervision,
    1,
  );

  onTestFinished(async () => {
    supervision.isStopped = true;

    await supervising;
    await rm(folder, { recursive: true, force: true });
  });

  return { filesFolder, startsPath, lines };
}

test('it restores a missing folder and starts the process in it', async () => {
  const ctx = await setupTest(async (folder) => {
    await mkdir(folder);
  });

  await waitFor(async () => {
    const starts = await Bun.file(ctx.startsPath).text();

    expect(starts).toStartWith(`${ctx.filesFolder}\n`);
  });

  expect(ctx.lines).toHaveLength(1);
  expect(ctx.lines[0]).toStartWith('the desktop could not start its terminal: ENOENT');
});

test('it logs each different failure once and keeps trying until the process starts', async () => {
  const tries: string[] = [];

  const ctx = await setupTest(async (folder) => {
    tries.push(folder);

    if (tries.length < 3) {
      throw new Error('a file is in the way');
    }

    await mkdir(folder);
  });

  await waitFor(async () => {
    const starts = await Bun.file(ctx.startsPath).text();

    expect(starts).toStartWith(`${ctx.filesFolder}\n`);
  });

  expect(tries).toHaveLength(3);
  expect(ctx.lines).toHaveLength(2);
  expect(ctx.lines[0]).toEndWith('and could not restore its folder: a file is in the way');
  expect(ctx.lines[1]).not.toContain('restore');
});
