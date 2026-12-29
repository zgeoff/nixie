import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { toSettledResult } from '@zgeoff/std';
import { SAVED_FILES } from './constants.ts';
import { INSTRUCTIONS_STORY } from './instructions-story.ts';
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

  expect({ kind: step.kind, names: names.toSorted() }).toStrictEqual({
    kind: 'rewrite',
    names: ['.shapes.lock', 'shapes.txt'],
  });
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
      '.shapes.lock',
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

test('it publishes the inventory of a completed store without saving it twice', async () => {
  const ctx = await setupTest();

  const shapesPath = join(ctx.folder, SAVED_FILES.shapes);
  const request = { folder: ctx.folder, parts: [REMINDERS_STORY], isFirst: false };

  await writeNextStore({ folder: ctx.folder, parts: [ctx.empty], isFirst: true });

  const previous = await readFile(shapesPath, 'utf8');

  await writeNextStore(request);

  const written = await readFile(shapesPath, 'utf8');

  await rename(shapesPath, join(ctx.folder, '0002', SAVED_FILES.pendingShapes));
  await writeFile(shapesPath, previous);

  const step = await writeNextStore(request);
  const names = await readdir(ctx.folder, { recursive: true });

  expect({
    step,
    names: names.toSorted(),
    shapes: await readFile(shapesPath, 'utf8'),
  }).toStrictEqual({
    step: { kind: 'nothing' },
    names: [
      '.shapes.lock',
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
    shapes: written,
  });
});

test('it publishes the recovered inventory and saves new shapes once when retries overlap', async () => {
  const ctx = await setupTest();

  const shapesPath = join(ctx.folder, SAVED_FILES.shapes);

  await writeNextStore({ folder: ctx.folder, parts: [ctx.empty], isFirst: true });

  const previous = await readFile(shapesPath, 'utf8');

  await writeNextStore({ folder: ctx.folder, parts: [REMINDERS_STORY], isFirst: false });

  const written = await readFile(shapesPath, 'utf8');

  await rename(shapesPath, join(ctx.folder, '0002', SAVED_FILES.pendingShapes));
  await writeFile(shapesPath, previous);

  const request = {
    folder: ctx.folder,
    parts: [REMINDERS_STORY, INSTRUCTIONS_STORY],
    isFirst: false,
  };

  const steps = await Promise.all([writeNextStore(request), writeNextStore(request)]);
  const published = await readFile(shapesPath, 'utf8');
  const names = await readdir(ctx.folder);

  expect({
    kinds: steps.map((step) => step.kind).toSorted(),
    names: names.toSorted(),
    shapes: published.trimEnd().split('\n'),
  }).toStrictEqual({
    kinds: ['nothing', 'save'],
    names: ['.shapes.lock', '0001', '0002', '0003', 'shapes.txt'],
    shapes: expect.arrayContaining(written.trimEnd().split('\n')),
  });
});

test('it keeps shapes recorded after a store was published without saving it twice', async () => {
  const ctx = await setupTest();

  const shapesPath = join(ctx.folder, SAVED_FILES.shapes);
  const completed = join(ctx.folder, '0002');
  const request = { folder: ctx.folder, parts: [REMINDERS_STORY], isFirst: false };

  await mkdir(join(ctx.folder, '0001'));
  await writeNextStore(request);

  const savedShapes = await readFile(shapesPath, 'utf8');

  const written = savedShapes.trimEnd().split('\n');

  await rename(shapesPath, join(completed, SAVED_FILES.pendingShapes));

  const added = 'reminders.reminder-set clear{extra:string} payload{} references[] attachments[]';

  await writeFile(shapesPath, `${[added, ...written.slice(0, 1)].toSorted().join('\n')}\n`);

  const step = await writeNextStore(request);
  const names = await readdir(ctx.folder);
  const storeEntries = await readdir(completed);

  expect({
    step,
    names: names.toSorted(),
    storeEntries: storeEntries.toSorted(),
    shapes: await readFile(shapesPath, 'utf8'),
  }).toStrictEqual({
    step: { kind: 'nothing' },
    names: ['.shapes.lock', '0001', '0002', 'shapes.txt'],
    storeEntries: ['reminders'],
    shapes: `${[...written, added].toSorted().join('\n')}\n`,
  });
});

test('it retries the first inventory after its destination becomes writable', async () => {
  const ctx = await setupTest();

  const shapesPath = join(ctx.folder, SAVED_FILES.shapes);
  const pending = join(ctx.folder, '0001', SAVED_FILES.pendingShapes);
  const request = { folder: ctx.folder, parts: [REMINDERS_STORY], isFirst: true };

  await writeNextStore(request);

  const written = await readFile(shapesPath, 'utf8');

  await rename(shapesPath, pending);
  await mkdir(shapesPath);

  const failed = await toSettledResult(writeNextStore(request));
  const pendingAfterFailure = await readFile(pending, 'utf8');

  await rmdir(shapesPath);

  const step = await writeNextStore(request);
  const names = await readdir(ctx.folder, { recursive: true });

  expect({
    failed,
    pendingAfterFailure,
    step,
    names: names.toSorted(),
    shapes: await readFile(shapesPath, 'utf8'),
  }).toStrictEqual({
    failed: { status: 'rejected', reason: expect.objectContaining({ code: 'EISDIR' }) },
    pendingAfterFailure: written,
    step: { kind: 'nothing' },
    names: [
      '.shapes.lock',
      '0001',
      '0001/reminders',
      '0001/reminders/reads.json',
      '0001/reminders/store.db.gz',
      'shapes.txt',
    ],
    shapes: written,
  });
});
