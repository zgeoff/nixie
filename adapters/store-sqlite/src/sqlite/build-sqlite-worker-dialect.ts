import type { Dialect } from 'kysely';
import { buildSqliteDialect } from './build-sqlite-dialect.ts';
import { DatabaseError } from './database-error.ts';
import { getSqliteWorkerFile } from './get-sqlite-worker-file.ts';
import type { DatabaseOptions, SqliteWorker, WorkerQueryResult, WorkerResponse } from './types.ts';

// Runs each query on a thread of its own. Calls onEnded when that thread ends and nobody stopped it.
export function buildSqliteWorkerDialect(
  path: string,
  options: DatabaseOptions = {},
  onEnded: () => void = () => {},
): Dialect {
  return buildSqliteDialect(path, options, startSqliteWorker.bind(null, onEnded));
}

interface PendingRequest {
  readonly resolve: (result: WorkerQueryResult) => void;
  readonly reject: (error: Error) => void;
}

function startSqliteWorker(onEnded: () => void): SqliteWorker {
  const ids = { next: 0 };

  const pending = new Map<number, PendingRequest>();
  const worker = new Worker(new URL(getSqliteWorkerFile(), import.meta.url).href);

  worker.addEventListener('message', (event: MessageEvent<WorkerResponse>) => {
    const request = pending.get(event.data.id);

    pending.delete(event.data.id);

    applyResponse(request, event.data);
  });

  // Whether someone asked for the stop, and whether the thread has gone.
  const life = { isStopping: false, isStopped: false };

  // Every request under way fails, and every later one fails at once.
  const end = (error: Error): void => {
    life.isStopped = true;

    worker.terminate();

    for (const request of pending.values()) {
      request.reject(error);
    }

    pending.clear();
  };

  // A crashed worker answers nothing more, and the close that its end brings finds it stopped.
  const endAlone = (error: Error): void => {
    if (life.isStopped) {
      return;
    }

    end(error);

    if (!life.isStopping) {
      onEnded();
    }
  };

  worker.addEventListener('error', (event: ErrorEvent) => {
    endAlone(new Error(`the SQLite worker failed: ${event.message}`));
  });

  worker.addEventListener('close', () => {
    endAlone(new Error('the SQLite worker ended'));
  });

  return {
    send(request) {
      // a terminated worker answers nothing, so a request it can't take fails at once
      if (life.isStopped) {
        return Promise.reject(new Error('the SQLite worker has stopped'));
      }

      const id = ids.next;
      const promise = Promise.withResolvers<WorkerQueryResult>();

      ids.next += 1;

      pending.set(id, promise);

      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a Worker takes no origin
      worker.postMessage({ ...request, id });

      return promise.promise;
    },

    // Terminates the worker even when its close fails, so a broken worker never keeps the process
    // alive.
    async stop() {
      life.isStopping = true;

      try {
        await this.send({ kind: 'close' });
      } finally {
        end(new Error('the SQLite worker has stopped'));
      }
    },
  };
}

function applyResponse(request: PendingRequest | undefined, response: WorkerResponse): void {
  if (request === undefined) {
    return;
  }

  if (response.ok) {
    request.resolve(response.result);
  } else {
    request.reject(new DatabaseError(response.error.message, response.error.code));
  }
}
