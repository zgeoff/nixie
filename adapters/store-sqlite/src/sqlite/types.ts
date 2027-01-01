import type { SQLQueryBindings } from 'bun:sqlite';

export interface DatabaseOptions {
  // Without secure_delete, SQLite leaves a deleted key in the file's free pages.
  readonly secureDelete?: boolean;

  readonly busyTimeoutMs?: number | undefined;

  readonly readonly?: boolean;

  // A restore attaches its read-only snapshot by file URL. Other callers pass plain paths.
  readonly fileURLs?: true;
}

export type WorkerRequest =
  | {
      readonly id: number;
      readonly kind: 'open';
      readonly path: string;
      readonly options: DatabaseOptions;
    }
  | {
      readonly id: number;
      readonly kind: 'query';
      readonly sql: string;
      readonly parameters: readonly SQLQueryBindings[];
    }
  | { readonly id: number; readonly kind: 'close' };

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

// What holds one connection and answers its requests, in the order they come.
export interface SqliteWorker {
  readonly send: (request: DistributiveOmit<WorkerRequest, 'id'>) => Promise<WorkerQueryResult>;
  readonly stop: () => Promise<void>;
}

export interface WorkerQueryResult {
  readonly rows: readonly unknown[];
  readonly changes?: number;
  readonly lastInsertRowid?: number | bigint;
}

export interface WorkerError {
  readonly message: string;
  readonly code: string | undefined;
}

export type WorkerResponse =
  | { readonly id: number; readonly ok: true; readonly result: WorkerQueryResult }
  | { readonly id: number; readonly ok: false; readonly error: WorkerError };
