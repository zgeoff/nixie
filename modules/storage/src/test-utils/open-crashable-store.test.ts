import { Database } from 'bun:sqlite';
import { expect, onTestFinished, test } from 'bun:test';
import { openCrashableStore } from './open-crashable-store.ts';

function setupTest() {
  const database = new Database(':memory:', { strict: true });

  onTestFinished(() => {
    database.close();
  });

  const crashing: { run: () => void } = { run: () => {} };

  const crashable = openCrashableStore(database, {
    onCommitHookError: () => {},
    onStatement: (statement) => {
      if (statement.sql.startsWith('begin')) {
        crashing.run();
      }
    },
  });

  crashing.run = crashable.crash;

  return { store: crashable.store };
}

test.each(['withWriteTransaction', 'withReadTransaction'] as const)(
  'it runs no work of %s when the crash lands between its begin and the work',
  async (method) => {
    const ctx = setupTest();
    const ran: string[] = [];

    void ctx.store[method](() => {
      ran.push('work');

      return Promise.resolve();
    });

    // The in-memory store answers with no I/O, so one turn of the event loop ends its work.
    await new Promise((resolve) => {
      setImmediate(resolve);
    });

    expect(ran).toStrictEqual([]);
  },
);
