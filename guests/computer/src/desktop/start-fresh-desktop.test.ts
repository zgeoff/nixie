import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startFreshDesktop } from './start-fresh-desktop';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'start-fresh-desktop-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  await mkdir(join(folder, 'tmp'), { recursive: true });
  await writeFile(join(folder, 'tmp', '.X99-lock'), '1234');

  return { folder };
}

test('it starts the desktop only after the files that the last guest left are gone', async () => {
  const ctx = await setupTest();

  const tmpFolder = join(ctx.folder, 'tmp');
  const seenAtStart: string[][] = [];

  await startFreshDesktop({
    locations: { display: ':99', vncSocketPath: join(ctx.folder, 'vnc.sock'), tmpFolder },
    processes: [],
    onDisplayExit: () => {},
    start: async () => {
      const left = await readdir(tmpFolder);

      seenAtStart.push(left);

      return { stop: () => {} };
    },
  });

  expect(seenAtStart).toStrictEqual([[]]);
});
