import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startDesktop } from './start-desktop.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'start-desktop-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  const locations = {
    display: ':99',
    vncSocketPath: join(folder, 'run', 'vnc.sock'),
    tmpFolder: join(folder, 'tmp'),
  };

  await mkdir(join(folder, 'run'), { recursive: true });
  await mkdir(join(folder, 'tmp', '.X11-unix'), { recursive: true });

  return { folder, locations };
}

test('it starts the desktop only after the files that the last guest left are gone', async () => {
  const ctx = await setupTest();

  await writeFile(ctx.locations.vncSocketPath, '');
  await writeFile(join(ctx.folder, 'tmp', '.X99-lock'), '1234');
  await writeFile(join(ctx.folder, 'tmp', '.X11-unix', 'X99'), '');

  const seenAtStart: string[][][] = [];

  await startDesktop({
    locations: ctx.locations,
    processes: [],
    onDisplayExit: () => {},
    log: () => {},
    restoreFolder: () => Promise.resolve(),
    runProcesses: async () => {
      const left = await Promise.all([
        readdir(join(ctx.folder, 'run')),
        readdir(join(ctx.folder, 'tmp'), { recursive: true }),
      ]);

      seenAtStart.push(left);

      return { stop: () => {} };
    },
  });

  expect(seenAtStart).toStrictEqual([[[], ['.X11-unix']]]);
});
