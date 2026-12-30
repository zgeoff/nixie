import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeDesktopStaleFiles } from './remove-desktop-stale-files.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'remove-desktop-stale-files-'));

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

test('it removes the VNC socket and the display lock and socket, and keeps their neighbours', async () => {
  const ctx = await setupTest();

  await writeFile(ctx.locations.vncSocketPath, '');
  await writeFile(join(ctx.folder, 'tmp', '.X99-lock'), '1234');
  await writeFile(join(ctx.folder, 'tmp', '.X11-unix', 'X99'), '');
  await writeFile(join(ctx.folder, 'tmp', '.X1-lock'), '5678');
  await writeFile(join(ctx.folder, 'tmp', '.X11-unix', 'X1'), '');
  await removeDesktopStaleFiles(ctx.locations);

  const left = await Promise.all([
    readdir(join(ctx.folder, 'run')),
    readdir(join(ctx.folder, 'tmp'), { recursive: true }).then((names) => names.toSorted()),
  ]);

  expect(left).toStrictEqual([[], ['.X1-lock', '.X11-unix', '.X11-unix/X1']]);
});
