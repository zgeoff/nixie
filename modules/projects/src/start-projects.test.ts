import { expect, onTestFinished, test } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { setShortIDDrawer } from '@heynixie/db/database';
import { makeErasureRunner } from '@heynixie/log/erasure';
import type { Log } from '@heynixie/log/records';
import { readRecordKeys, withWriteTransaction } from '@heynixie/log/records';
import { localDataStorage, restoreDataBackup, writeDataBackup } from '@heynixie/log/storage';
import { buildTestErasureEffects, startTestLog, startTestWriter } from '@heynixie/log/test-utils';
import invariant from 'tiny-invariant';
import { createSQLiteBlobStore } from './blob/create-sqlite-blob-store';
import { startProjects } from './start-projects';
import type { BlobStore, ProjectContext, ProjectTables } from './types';

async function setupTest(overrides?: ProjectContext['limits']) {
  const limits = overrides ?? { projectBytes: 100, totalBytes: 200 };

  const page = {
    put: 'panel/top',
    bytes: new TextEncoder().encode('sea'),
    mediaType: 'text/plain',
  };

  const update = { ...page, bytes: new TextEncoder().encode('bay') };
  const snapshotHash = 'test';
  const definitions = () => ({ snapshotHash });

  const runtime = await startTestLog();

  const blobs = createSQLiteBlobStore(runtime.writer);

  const start = async (log: Log, adapter: BlobStore) => {
    const effects = buildTestErasureEffects();
    const erasure = makeErasureRunner({ log, definitions, effects: effects.effects });

    const owner = await startProjects({ log, definitions, limits, blobs: adapter, erasure });

    return { owner, erasure, effects, projects: owner.forScope('panels') };
  };

  const service = await start(runtime.log, blobs);
  const initial = await service.projects.create('reef', 'create');

  invariant(!('error' in initial));

  const saved = await service.projects.commit(initial, [page], 'save');

  invariant(!('error' in saved));

  return { page, update, ...runtime, ...service, blobs, start, initial, saved };
}

test('it refuses an ID collision without changing a project or its revisions', async () => {
  const ctx = await setupTest();

  onTestFinished(() => {
    setShortIDDrawer(null);
  });

  setShortIDDrawer(() => ctx.saved.project);

  const collision = await ctx.projects.create('elsewhere', 'collision');

  expect(collision).toStrictEqual({ error: 'conflict' });

  setShortIDDrawer(() => ctx.saved.revision);

  const edit = await ctx.projects.commit(ctx.saved, [ctx.update], 'collision-edit');

  expect(edit).toStrictEqual({ error: 'conflict' });

  const original = await ctx.projects.read(ctx.saved, { path: ctx.page.put });

  expect(original).toStrictEqual(ctx.page.bytes);
});

test('it discards every new file when a later blob write fails', async () => {
  const ctx = await setupTest();

  const written: string[] = [];

  const broken = await ctx.start(ctx.log, {
    ...ctx.blobs,
    put: async (id, bytes) => {
      await ctx.blobs.put(id, bytes);

      written.push(id);

      if (written.length === 2) {
        throw new Error('disk full');
      }
    },
  });

  const second = { ...ctx.update, put: 'icon', bytes: new Uint8Array([1, 2, 3]) };

  const failure = await broken.projects.commit(ctx.saved, [ctx.update, second], 'interrupted');

  expect(failure).toStrictEqual({ error: 'unavailable' });
  expect(written).toHaveLength(2);

  const leftovers = await Promise.all(written.map((id) => ctx.blobs.get(id)));

  expect(leftovers).toStrictEqual([null, null]);

  const current = await ctx.projects.head(ctx.saved.project);

  expect(current).toStrictEqual(ctx.saved);
});

test('it rolls back detachments on refusal and hides the project during interrupted erasure', async () => {
  const ctx = await setupTest();

  const id = ctx.saved.project;

  await withWriteTransaction(ctx.writer, async (tx) => {
    await ctx.projects.pin(tx, ctx.saved, 'working');
    await ctx.projects.pin(tx, ctx.initial, 'live');
  });

  const refused = await ctx.owner.forget(id, (tx) => ctx.projects.unpin(tx, id, 'working'));

  expect(refused).toStrictEqual({ error: 'referenced', references: ['live'] });

  const restored = await ctx.projects.readPin(id, 'working');

  expect(restored).toStrictEqual(ctx.saved);

  ctx.effects.crashAt('erasure.begun');

  const [interrupted] = await Promise.allSettled([
    ctx.owner.forget(id, async (tx) => {
      await ctx.projects.unpin(tx, id, 'working');
      await ctx.projects.unpin(tx, id, 'live');
    }),
  ]);

  expect(interrupted).toMatchObject({ status: 'rejected' });

  const hidden = await ctx.projects.read(ctx.saved, { path: ctx.page.put });

  expect(hidden).toMatchObject({ error: 'missing' });

  const resumed = await ctx.owner.forget(id);

  expect(resumed).toStrictEqual({ status: 'erasing' });

  const [rejected] = await Promise.allSettled([
    withWriteTransaction(ctx.writer, (tx) => ctx.projects.pin(tx, ctx.saved, 'late')),
  ]);

  expect(rejected).toMatchObject({ status: 'rejected', reason: { failure: { error: 'missing' } } });

  await ctx.erasure.finishOpen();

  expect(ctx.effects.calls.some((call) => call.startsWith('removeTurnInputs'))).toBeFalse();
});

test('it removes all project keys and bytes when a forget completes', async () => {
  const ctx = await setupTest();

  const db = ctx.writer.db.$extendTables<ProjectTables>();

  const held = await db.selectFrom('projects').select('key_id').executeTakeFirstOrThrow();

  const keys = [held.key_id];

  const before = await readRecordKeys(ctx.log, keys);

  expect(before.has(held.key_id)).toBeTrue();

  const removed = await ctx.owner.forget(ctx.saved.project);

  expect(removed).toStrictEqual({ status: 'forgotten' });

  const after = await readRecordKeys(ctx.log, keys);

  expect(after.has(held.key_id)).toBeFalse();

  for (const table of [
    'project_blobs',
    'project_versions',
    'project_revisions',
    'projects',
    'project_pending',
  ] as const) {
    const count = await db
      .selectFrom(table)
      .select((builder) => builder.fn.countAll().as('held'))
      .executeTakeFirstOrThrow();

    expect(count.held).toBe(0);
  }
});

test('it reuses bytes across all retained revisions when a file changes back', async () => {
  const ctx = await setupTest({ projectBytes: 6, totalBytes: 6 });
  const changed = await ctx.projects.commit(ctx.saved, [ctx.update], 'change');

  invariant(!('error' in changed));

  const reverted = await ctx.projects.commit(changed, [ctx.page], 'revert');

  invariant(!('error' in reverted));

  const file = await ctx.projects.read(reverted, { path: ctx.page.put });

  expect(file).toStrictEqual(ctx.page.bytes);
});

test('it refuses replacement bytes in the SQLite adapter and permits repeated removal', async () => {
  const ctx = await setupTest();

  const id = crypto.randomUUID();

  const bytes = new Uint8Array([18, 19]);

  await ctx.blobs.put(id, bytes);
  await ctx.blobs.put(id, bytes);

  const [refused] = await Promise.allSettled([ctx.blobs.put(id, new Uint8Array([20]))]);

  expect(refused).toMatchObject({ status: 'rejected' });

  const original = await ctx.blobs.get(id);

  expect(original).toStrictEqual(bytes);

  await ctx.blobs.remove(id);
  await ctx.blobs.remove(id);

  const absent = await ctx.blobs.get(id);

  expect(absent).toBeNull();
});

test('it preserves identities through moves and edits, restores whole revisions and keeps scopes separate', async () => {
  const ctx = await setupTest();

  const projects = ctx.projects;
  const owner = ctx.owner;
  const initial = ctx.initial;
  const saved = ctx.saved;
  const page = ctx.page;
  const update = ctx.update;

  const files = await projects.list(saved, 'panel');

  invariant(!('error' in files) && files[0]);

  const file = files[0].file;

  const moved = await projects.commit(saved, [update, { move: page.put, to: 'View' }], 'move');

  invariant(!('error' in moved));

  const entries = await projects.list(moved, '');

  expect(entries).toStrictEqual([{ file, path: 'View', mediaType: 'text/plain', size: 3 }]);

  const byID = await projects.read(moved, { file });

  expect(byID).toStrictEqual(update.bytes);

  const beforeMove = await projects.read(saved, { file });

  expect(beforeMove).toStrictEqual(page.bytes);

  const empty = await projects.list(initial, '');

  expect(empty).toStrictEqual([]);

  const caseMismatch = await projects.read(moved, { path: 'view' });

  expect(caseMismatch).toStrictEqual({ error: 'missing', path: 'view' });

  const wrongScope = await owner.forScope('screens').read(saved, { file });

  expect(wrongScope).toMatchObject({ error: 'missing' });

  const replaced = await projects.commit(moved, [{ remove: 'View' }, page], 'again');

  invariant(!('error' in replaced));

  const removed = await projects.read(replaced, { file });

  expect(removed).toMatchObject({ error: 'missing' });

  const restored = await projects.restore(replaced, saved.revision, 'restore');

  invariant(!('error' in restored));

  expect(restored).not.toStrictEqual(saved);

  const afterRestore = await projects.list(restored, '');

  expect(afterRestore).toStrictEqual(files);

  const retry = await projects.commit(initial, [page], 'save');

  expect(retry).toStrictEqual(saved);

  const conflict = await projects.commit(initial, [update], 'save');

  expect(conflict).toStrictEqual({ error: 'conflict' });

  const stale = await projects.commit(saved, [], 'old');

  expect(stale).toStrictEqual({ error: 'stale', current: restored });
});

test('it aborts the whole edit when a later change fails or another writer wins', async () => {
  const ctx = await setupTest();

  const projects = ctx.projects;
  const saved = ctx.saved;
  const writer = ctx.writer;
  const page = ctx.page;
  const update = ctx.update;

  const failed = await projects.commit(saved, [update, { remove: 'missing' }], 'fail');

  expect(failed).toStrictEqual({ error: 'missing' });

  const first = await projects.stage({ expected: saved, changes: [update] }, 'first');

  const second = await projects.stage(
    { expected: saved, changes: [{ remove: page.put }] },
    'second',
  );

  invariant(!('error' in first) && !('error' in second));

  const abort = withWriteTransaction(writer, async (tx) => {
    const snapshot = await projects.apply(tx, first);

    await projects.pin(tx, snapshot, 'live');

    throw new Error('cancelled');
  });

  const [rolledBack] = await Promise.allSettled([abort]);

  expect(rolledBack).toMatchObject({ status: 'rejected', reason: { message: 'cancelled' } });

  const unchanged = await projects.head(saved.project);

  expect(unchanged).toStrictEqual(saved);

  const emptyPin = await projects.readPin(saved.project, 'live');

  expect(emptyPin).toBeNull();

  const head = await withWriteTransaction(writer, async (tx) => {
    const snapshot = await projects.apply(tx, second);

    await projects.pin(tx, snapshot, 'live');

    return snapshot;
  });

  const [stale] = await Promise.allSettled([
    withWriteTransaction(writer, (tx) => projects.apply(tx, first)),
  ]);

  expect(stale).toMatchObject({
    status: 'rejected',
    reason: { failure: { error: 'stale', current: head } },
  });

  await projects.discard(first);

  const published = await projects.readPin(saved.project, 'live');

  expect(published).toStrictEqual(head);

  const previous = await projects.read(saved, { path: page.put });

  expect(previous).toStrictEqual(page.bytes);
});

test('it counts new content once and charges history to both limits', async () => {
  const ctx = await setupTest({ projectBytes: 3, totalBytes: 5 });

  const projects = ctx.projects;
  const saved = ctx.saved;
  const page = ctx.page;
  const update = ctx.update;

  const next = await projects.commit(saved, [page, { ...page, put: 'copy' }], 'reuse');

  invariant(!('error' in next));

  const projectLimit = await projects.commit(next, [update], 'edit');

  expect(projectLimit).toMatchObject({ error: 'too_large', limit: 'project' });

  const copy = await projects.create('copy', 'other');

  invariant(!('error' in copy));

  const totalLimit = await projects.commit(copy, [page], 'copy');

  expect(totalLimit).toMatchObject({ error: 'too_large', limit: 'total' });

  const head = await projects.head(saved.project);

  expect(head).toStrictEqual(next);

  const retained = await projects.read(saved, { path: page.put });

  expect(retained).toStrictEqual(page.bytes);
});

test('it clears an interrupted stage on restart without dropping the published file', async () => {
  const ctx = await setupTest();

  const projects = ctx.projects;
  const log = ctx.log;
  const saved = ctx.saved;
  const start = ctx.start;
  const blobs = ctx.blobs;
  const page = ctx.page;
  const update = ctx.update;

  const stage = await projects.stage({ expected: saved, changes: [update] }, 'change');

  invariant(!('error' in stage));

  const restarted = await start(log, blobs);

  const [abandoned] = await Promise.allSettled([
    withWriteTransaction(log.writer, (tx) => restarted.projects.apply(tx, stage)),
  ]);

  expect(abandoned).toMatchObject({
    status: 'rejected',
    reason: { failure: { error: 'unavailable' } },
  });

  const original = await restarted.projects.read(saved, { path: page.put });

  expect(original).toStrictEqual(page.bytes);

  const recovered = await restarted.projects.commit(saved, [update], 'change');

  expect(recovered).toHaveProperty('revision');
});

test('it can change adapters without changing references and reports unreadable bytes', async () => {
  const ctx = await setupTest();

  const blobs = ctx.blobs;
  const log = ctx.log;
  const start = ctx.start;
  const saved = ctx.saved;
  const page = ctx.page;

  const storage = new Map<string, Uint8Array<ArrayBuffer>>();

  const readAndCopy = async (id: string) => {
    const sealed = await blobs.get(id);

    invariant(sealed);

    storage.set(id, sealed);

    return sealed;
  };

  const changed = await start(log, { ...blobs, get: readAndCopy });
  const first = await changed.projects.read(saved, { path: page.put });

  expect(first).toStrictEqual(page.bytes);

  const readCopy = (id: string) => Promise.resolve(storage.get(id) ?? null);

  const next = await start(log, { ...blobs, get: readCopy });
  const second = await next.projects.read(saved, { path: page.put });

  expect(second).toStrictEqual(page.bytes);

  storage.clear();

  const missing = await next.projects.read(saved, { path: page.put });

  expect(missing).toStrictEqual({ error: 'unavailable', path: page.put });
});

test('it restores current and pinned revisions from a backup taken before local erasure', async () => {
  const ctx = await setupTest();

  const writer = ctx.writer;
  const projects = ctx.projects;
  const owner = ctx.owner;
  const log = ctx.log;
  const start = ctx.start;
  const saved = ctx.saved;
  const dataDir = ctx.dataDir;
  const clock = ctx.clock;
  const effects = ctx.effects;
  const page = ctx.page;
  const update = ctx.update;

  await withWriteTransaction(writer, (tx) => projects.pin(tx, saved, 'display'));

  const current = await projects.commit(saved, [update], 'edit');

  invariant(!('error' in current));

  const directory = join(dataDir, 'pair');

  await writeDataBackup({ storage: localDataStorage, dataDir, directory, onCopied: () => {} });

  const blocked = await owner.forget(saved.project);

  expect(blocked).toStrictEqual({ error: 'referenced', references: ['display'] });

  await withWriteTransaction(writer, (tx) => projects.unpin(tx, saved.project, 'display'));

  const copy = await projects.create('independent', 'copy');

  invariant(!('error' in copy));

  const other = await projects.commit(copy, [page], 'independent');

  invariant(!('error' in other));

  const forgotten = await owner.forget(saved.project);

  expect(forgotten).toStrictEqual({ status: 'forgotten' });
  expect(effects.calls).toContain('writeBackupFloor');

  const hidden = await projects.read(saved, { path: page.put });

  expect(hidden).toMatchObject({ error: 'missing' });

  const independent = await projects.read(other, { path: page.put });

  expect(independent).toStrictEqual(page.bytes);

  const [pin] = await Promise.allSettled([
    withWriteTransaction(writer, (tx) => projects.pin(tx, saved, 'late')),
  ]);

  expect(pin).toMatchObject({ status: 'rejected', reason: { failure: { error: 'missing' } } });

  const target = join(dataDir, 'restored');

  await mkdir(target);

  await restoreDataBackup({
    storage: localDataStorage,
    dataDir: target,
    directory,
    stagingDir: join(target, 'staging'),
    clock,
  });

  const restoredWriter = await startTestWriter({
    dataDir: target,
    clock,
    installsRestorePause: true,
  });

  onTestFinished(() => restoredWriter.stop());

  const restored = await start(
    { ...log, writer: restoredWriter },
    createSQLiteBlobStore(restoredWriter),
  );

  const restoredHead = await restored.projects.head(saved.project);

  expect(restoredHead).toStrictEqual(current);

  const restoredPin = await restored.projects.readPin(saved.project, 'display');

  expect(restoredPin).toStrictEqual(saved);

  const restoredSaved = await restored.projects.read(saved, { path: page.put });

  expect(restoredSaved).toStrictEqual(page.bytes);

  const restoredCurrent = await restored.projects.read(current, { path: page.put });

  expect(restoredCurrent).toStrictEqual(update.bytes);
});
