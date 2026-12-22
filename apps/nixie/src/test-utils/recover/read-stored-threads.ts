import { buildOwner } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import invariant from 'tiny-invariant';

export interface StoredThread {
  readonly threadID: string;
  readonly state: string;

  // true from the first message a step takes until the step ends
  readonly isStepping: boolean;

  // The kinds of the agent's own records of the thread, in order.
  readonly records: readonly string[];
}

interface ThreadRows {
  readonly threads_threads: {
    readonly thread_id: string;
    readonly feature: string;
    readonly state: string;
    readonly is_stepping: 0 | 1;
  };
}

interface RecordRows {
  readonly agent_records: {
    readonly seq: number;
    readonly thread_id: string;
    readonly kind: string;
  };
}

const THREADS = buildOwner<ThreadRows>('threads', []);
const RECORDS = buildOwner<RecordRows>('agent', []);

// Reads one feature's threads from the store of a nixie that no longer runs, as its last commit left
// them.
export async function readStoredThreads(
  dataPath: string,
  feature: string,
): Promise<readonly StoredThread[]> {
  const opened = await openSqliteStore(dataPath, { onCommitHookError: () => {} });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  const stored = await opened.store.withReadTransaction(async (tx) => ({
    threads: await THREADS.toTables(tx)
      .selectFrom('threads_threads')
      .select(['thread_id', 'state', 'is_stepping'])
      .where('feature', '=', feature)
      .orderBy('thread_id')
      .execute(),
    records: await RECORDS.toTables(tx)
      .selectFrom('agent_records')
      .select(['thread_id', 'kind'])
      .orderBy('seq')
      .execute(),
  }));

  await opened.store.close();

  return stored.threads.map((thread) => ({
    threadID: thread.thread_id,
    state: thread.state,
    isStepping: thread.is_stepping === 1,
    records: stored.records
      .filter((record) => record.thread_id === thread.thread_id)
      .map((record) => record.kind),
  }));
}
