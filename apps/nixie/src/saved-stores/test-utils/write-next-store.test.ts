import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { INSTRUCTIONS_STORY } from './instructions-story.ts';
import { REMINDERS_STORY } from './reminders-story.ts';
import { writeNextStore } from './write-next-store.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-next-store-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  return { folder };
}

test('it writes shapes.txt and saves no store when the request names no part', async () => {
  const ctx = await setupTest();
  const store = await writeNextStore({ folder: ctx.folder, parts: [REMINDERS_STORY], saved: [] });
  const names = await readdir(ctx.folder);

  expect({ store, names }).toStrictEqual({ store: null, names: ['shapes.txt'] });
});

test('it saves the stores of the named parts alone, in the folder after the newest', async () => {
  const ctx = await setupTest();

  await mkdir(join(ctx.folder, '0009'));

  const store = await writeNextStore({
    folder: ctx.folder,
    parts: [REMINDERS_STORY, INSTRUCTIONS_STORY],
    saved: ['reminders'],
  });

  const names = await readdir(ctx.folder, { recursive: true });

  expect({ store, names: names.toSorted() }).toStrictEqual({
    store: '0010',
    names: [
      '0009',
      '0010',
      '0010/install.db.zst',
      '0010/reminders',
      '0010/reminders/reads.json',
      '0010/reminders/store.db.zst',
      'shapes.txt',
    ],
  });
});
