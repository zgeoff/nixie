import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { REMINDERS_STORY } from './reminders-story.ts';
import type { StoryPart } from './types.ts';
import { writeNextStore } from './write-next-store.ts';

async function setupTest() {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-next-store-'));

  onTestFinished(() => rm(folder, { recursive: true, force: true }));

  // Lists the reminders, and writes none.
  const empty: StoryPart = { ...REMINDERS_STORY, write: () => Promise.resolve() };

  return { folder, empty };
}

test('it writes shapes.txt and saves no store until the first is asked for', async () => {
  const ctx = await setupTest();
  const step = await writeNextStore({ folder: ctx.folder, parts: [ctx.empty], isFirst: false });
  const names = await readdir(ctx.folder);

  expect({ kind: step.kind, names }).toStrictEqual({ kind: 'rewrite', names: ['shapes.txt'] });
});

test('it saves the next store when the story writes a new shape', async () => {
  const ctx = await setupTest();

  const parts = [REMINDERS_STORY];

  await writeNextStore({ folder: ctx.folder, parts: [ctx.empty], isFirst: true });

  const saved = await writeNextStore({ folder: ctx.folder, parts, isFirst: false });
  const names = await readdir(ctx.folder, { recursive: true });

  expect({ kind: saved.kind, names: names.toSorted() }).toStrictEqual({
    kind: 'save',
    names: [
      '0001',
      '0001/reminders',
      '0001/reminders/reads.json',
      '0001/reminders/store.db.gz',
      '0002',
      '0002/reminders',
      '0002/reminders/reads.json',
      '0002/reminders/store.db.gz',
      'shapes.txt',
    ],
  });
});

test('it does nothing when the story writes no new shape', async () => {
  const ctx = await setupTest();

  const parts = [ctx.empty];

  await writeNextStore({ folder: ctx.folder, parts, isFirst: true });

  const step = await writeNextStore({ folder: ctx.folder, parts, isFirst: false });

  expect(step).toStrictEqual({ kind: 'nothing' });
});

test('it saves the store on the next try when a save failed', async () => {
  const ctx = await setupTest();

  const parts = [REMINDERS_STORY];

  await writeNextStore({ folder: ctx.folder, parts: [ctx.empty], isFirst: true });

  // A part named inside a folder that does not exist makes the save fail, for root too, whom a
  // read-only folder does not stop.
  const misplaced = [{ ...REMINDERS_STORY, name: 'missing/reminders' }];

  // Under expect().rejects, Bun runs no setImmediate, which the story waits on.
  const failed = await writeNextStore({
    folder: ctx.folder,
    parts: misplaced,
    isFirst: false,
  }).catch((error: unknown) => error);

  const retried = await writeNextStore({ folder: ctx.folder, parts, isFirst: false });

  expect({ failed, retried }).toStrictEqual({
    failed: expect.objectContaining({ code: 'ENOENT' }),
    retried: { kind: 'save', store: '0002', parts: ['reminders'], lines: expect.any(Array) },
  });
});
