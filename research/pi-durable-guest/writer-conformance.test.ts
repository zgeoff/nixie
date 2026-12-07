import { expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { SqliteStorage } from '@earendil-works/pi-durable/storage/sqlite';
import { createStorageConformance } from '@earendil-works/pi-durable/testing';
import { CompiledQuery } from '../../modules/log/node_modules/kysely';
import { startWriter } from '../../modules/log/src/writer/start-writer.ts';
import { openWriterDatabase } from './open-writer-database.ts';

// The suite's own adapter awaits a rejection with `expect(promise).rejects`, and under `bun test`
// that wait never returns for a promise that settles from the writer's worker thread. This adapter
// awaits the promise itself.
const cases = createStorageConformance({
  assertions: {
    ok: (value, message) => expect(value, message).toBeTruthy(),
    strictEqual: (actual, expected) => expect(actual).toBe(expected),
    deepEqual: (actual, expected) => expect(actual).toEqual(expected),
    partialDeepEqual: (actual, expected) => expect(actual).toMatchObject(expected as object),
    greaterThan: (actual, expected) => expect(actual).toBeGreaterThan(expected),
    rejects: async (operation, messageIncludes) => {
      const message = await operation.then(
        () => 'the operation resolved',
        (error: unknown) => (error instanceof Error ? error.message : String(error)),
      );

      expect(message).toContain(messageIncludes);
    },
  },
  withStorage: async (use) => {
    const dataDir = await mkdtemp(join(tmpdir(), 'pi-durable-guest-'));
    const writer = await startWriter({ dataDir });
    const storage = await SqliteStorage.open(openWriterDatabase(writer), { prefix: 'pi_' });

    try {
      await use(storage);
    } finally {
      await writer.stop();
      await rm(dataDir, { recursive: true, force: true });
    }
  },
});

test.each(cases.map((conformanceCase) => [conformanceCase.name, conformanceCase] as const))(
  "nixie's writer: %s",
  async (_name, conformanceCase) => {
    await conformanceCase.run();
  },
);

test("a row of the host's own lands or rolls back with the library's commit", async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'pi-durable-guest-'));
  const writer = await startWriter({ dataDir });
  let shouldFail = false;
  const database = openWriterDatabase(writer, {
    beforeCommit: async (tx) => {
      await tx.executeQuery(CompiledQuery.raw('INSERT INTO spike_events (note) VALUES (?)', ['x']));

      if (shouldFail) {
        throw new Error('the host refused the commit');
      }
    },
  });
  await database.exec('CREATE TABLE spike_events (id INTEGER PRIMARY KEY, note TEXT NOT NULL)');
  const storage = await SqliteStorage.open(database, { prefix: 'pi_' });
  const before = await database.get<{ n: number }>('SELECT count(*) AS n FROM spike_events');
  const firstID = await storage.mintId();
  await storage.commit(
    [[{ type: 'conversation', value: { id: firstID, ownership: { kind: 'ownerless' } } } as never]],
    () => undefined,
    BACKGROUND_CONTEXT,
  );
  const afterStored = await database.get<{ n: number }>('SELECT count(*) AS n FROM spike_events');

  shouldFail = true;
  const secondID = await storage.mintId();
  const refused = await storage
    .commit(
      [[{ type: 'conversation', value: { id: secondID, ownership: { kind: 'ownerless' } } } as never]],
      () => undefined,
      BACKGROUND_CONTEXT,
    )
    .then(
      () => 'stored',
      (error: Error) => error.message,
    );
  const conversations = await database.get<{ n: number }>(
    'SELECT count(*) AS n FROM pi_conversations',
  );
  const afterRefused = await database.get<{ n: number }>('SELECT count(*) AS n FROM spike_events');

  await writer.stop();
  await rm(dataDir, { recursive: true, force: true });

  expect({
    stored: (afterStored?.n ?? 0) - (before?.n ?? 0),
    refused,
    conversations: conversations?.n,
    afterRefused: (afterRefused?.n ?? 0) - (afterStored?.n ?? 0),
  }).toStrictEqual({
    stored: 1,
    refused: 'the host refused the commit',
    conversations: 1,
    afterRefused: 0,
  });
});
