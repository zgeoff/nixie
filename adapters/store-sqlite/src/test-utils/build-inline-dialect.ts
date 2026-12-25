import type { Dialect } from 'kysely';
import { buildSqliteDialect } from '../sqlite/build-sqlite-dialect.ts';
import { DatabaseError } from '../sqlite/database-error.ts';
import { makeWorkerAnswer } from '../sqlite/make-worker-answer.ts';
import type { DatabaseOptions, SqliteWorker } from '../sqlite/types.ts';

// The dialect that a store runs on, with the test's own thread in place of the store's.
export function buildInlineDialect(path: string, options: DatabaseOptions = {}): Dialect {
  return buildSqliteDialect(path, options, createInlineWorker);
}

function createInlineWorker(): SqliteWorker {
  const answerRequest = makeWorkerAnswer();

  const worker: SqliteWorker = {
    send: (request) => {
      const response = answerRequest({ ...request, id: 0 });

      return response.ok
        ? Promise.resolve(response.result)
        : Promise.reject(new DatabaseError(response.error.message, response.error.code));
    },
    stop: async () => {
      await worker.send({ kind: 'close' });
    },
  };

  return worker;
}
