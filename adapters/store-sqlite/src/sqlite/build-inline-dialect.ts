import type { Dialect } from 'kysely';
import { buildSqliteDialect } from './build-sqlite-dialect.ts';
import { DatabaseError } from './database-error.ts';
import { makeWorkerAnswer } from './make-worker-answer.ts';
import type { DatabaseOptions, SqliteWorker } from './types.ts';

// Inspecting a closed store needs only a few catalog reads before the writer starts.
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
