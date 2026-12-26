import { expect, onTestFinished, test } from 'bun:test';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sqliteWorkerEntry } from '@heynixie/store-sqlite';
import { waitFor } from '@zgeoff/testing';
import { createTempDir } from '@zgeoff/testing/fs';
import { z } from 'zod';
import { buildFaultWorker } from './build-fault-worker.ts';
import { parseFaultPoint } from './parse-fault-point.ts';

function setupTest() {
  const folder = createTempDir('fault-worker').path;
  const path = join(folder, 'garden.db');
  const resultSchema = z.object({ rows: z.array(z.unknown()) });

  const answerSchema = z.object({
    id: z.int(),
    ok: z.boolean(),
    result: resultSchema.optional(),
  });

  // Opens the file as the store does: it starts the SQLite worker, then adds its own listener.
  // heard gets a line for each answer.
  const open = (WorkerOnFile: typeof Worker, heard: string[]) => {
    const worker = new WorkerOnFile(pathToFileURL(sqliteWorkerEntry).href);

    const answers: z.infer<typeof answerSchema>[] = [];
    const ids = { next: 0 };

    onTestFinished(() => {
      worker.terminate();
    });

    worker.addEventListener('message', (event: MessageEvent<unknown>) => {
      const answer = answerSchema.parse(event.data);

      answers.push(answer);
      heard.push(`${answer.ok ? 'done' : 'failed'} ${String(answer.id)}`);
    });

    const send = (request: Readonly<Record<string, unknown>>) => {
      const id = ids.next;

      ids.next += 1;

      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a Worker takes no origin
      worker.postMessage({ ...request, id });

      return waitFor(() => {
        const answer = answers.find((candidate) => candidate.id === id);

        expect(answer).toBeDefined();

        return answer?.result?.rows ?? [];
      });
    };

    return {
      open: () => send({ kind: 'open', path, options: {} }),
      query: (sql: string, parameters: readonly string[] = []) =>
        send({ kind: 'query', sql, parameters }),
    };
  };

  return {
    open,

    // The kinds that another connection to the file reads.
    readKept: async () => {
      const reader = open(Worker, []);

      await reader.open();

      return reader.query('select kind from events_log');
    },
  };
}

test("it kills on the worker's answer to the commit, before the store hears that answer", async () => {
  const ctx = setupTest();
  const heard: string[] = [];

  const FaultWorker = buildFaultWorker(
    Worker,
    parseFaultPoint('after-commit:garden.watered'),
    () => {
      heard.push('kill');
    },
  );

  const store = ctx.open(FaultWorker, heard);

  await store.open();
  await store.query('create table events_log (kind text)');
  await store.query('begin immediate');
  await store.query('insert into "events_log" ("kind") values (?)', ['garden.watered']);
  await store.query('commit');

  expect(heard).toStrictEqual(['done 0', 'done 1', 'done 2', 'done 3', 'kill', 'done 4']);

  const kept = await ctx.readKept();

  expect(kept).toStrictEqual([{ kind: 'garden.watered' }]);
});

test('it kills before the commit reaches the worker', async () => {
  const ctx = setupTest();

  // a kill never returns, so nothing after it runs
  const FaultWorker = buildFaultWorker(
    Worker,
    parseFaultPoint('before-commit:garden.watered'),
    () => {
      throw new Error('killed');
    },
  );

  const store = ctx.open(FaultWorker, []);

  await store.open();
  await store.query('create table events_log (kind text)');
  await store.query('begin immediate');
  await store.query('insert into "events_log" ("kind") values (?)', ['garden.watered']);

  expect(() => store.query('commit')).toThrowWithMessage(Error, 'killed');

  const kept = await ctx.readKept();

  expect(kept).toStrictEqual([]);
});

test.each(['before-commit', 'after-commit'])(
  'it passes %s of a transaction that appends another kind, or follows a rolled-back one',
  async (moment) => {
    const ctx = setupTest();
    const heard: string[] = [];

    const FaultWorker = buildFaultWorker(
      Worker,
      parseFaultPoint(`${moment}:garden.watered`),
      () => {
        heard.push('kill');
      },
    );

    const store = ctx.open(FaultWorker, heard);

    await store.open();
    await store.query('create table events_log (kind text)');
    await store.query('begin immediate');
    await store.query('insert into "events_log" ("kind") values (?)', ['garden.watered']);
    await store.query('rollback');
    await store.query('begin immediate');
    await store.query('insert into "events_log" ("kind") values (?)', ['garden.weeded']);
    await store.query('commit');

    expect(heard).not.toContain('kill');

    const kept = await ctx.readKept();

    expect(kept).toStrictEqual([{ kind: 'garden.weeded' }]);
  },
);

test.each(['before-commit', 'after-commit'])(
  'it passes %s of a transaction that holds the kind only in another column',
  async (moment) => {
    const ctx = setupTest();
    const heard: string[] = [];

    const FaultWorker = buildFaultWorker(
      Worker,
      parseFaultPoint(`${moment}:garden.watered`),
      () => {
        heard.push('kill');
      },
    );

    const store = ctx.open(FaultWorker, heard);

    await store.open();
    await store.query('create table events_log (subject_id text, kind text)');
    await store.query('begin immediate');

    await store.query('insert into "events_log" ("subject_id", "kind") values (?, ?)', [
      'garden.watered',
      'garden.weeded',
    ]);

    await store.query('commit');

    expect(heard).not.toContain('kill');

    const kept = await ctx.readKept();

    expect(kept).toStrictEqual([{ kind: 'garden.weeded' }]);
  },
);

test('it passes a commit that the worker refuses', async () => {
  const ctx = setupTest();
  const heard: string[] = [];

  const FaultWorker = buildFaultWorker(
    Worker,
    parseFaultPoint('after-commit:garden.watered'),
    () => {
      heard.push('kill');
    },
  );

  const store = ctx.open(FaultWorker, heard);

  await store.open();
  await store.query('create table beds (id text primary key)');

  await store.query(
    'create table events_log (kind text, bed text references beds deferrable initially deferred)',
  );

  await store.query('begin immediate');

  await store.query('insert into "events_log" ("kind", "bed") values (?, ?)', [
    'garden.watered',
    'missing',
  ]);

  await store.query('commit');

  expect(heard).toStrictEqual(['done 0', 'done 1', 'done 2', 'done 3', 'done 4', 'failed 5']);
});
