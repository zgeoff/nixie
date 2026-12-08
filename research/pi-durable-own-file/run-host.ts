import { Database } from 'bun:sqlite';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Socket } from 'node:net';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Storage, StorageWrite } from '@earendil-works/pi-durable';
import { logProjections } from '../../modules/log/src/record/log-projections.ts';
import { withWriteTransaction } from '../../modules/log/src/record/with-write-transaction.ts';
import { writeRecordsInTransaction } from '../../modules/log/src/record/write-records-in-transaction.ts';
import type { Log } from '../../modules/log/src/types.ts';
import { startWriter } from '../../modules/log/src/writer/start-writer.ts';
import { CompiledQuery } from '../../modules/log/node_modules/kysely';
import { loadLibrary } from './load-library.ts';
import { makeFrameReader, writeFrame } from './make-frame-reader.ts';
import { openBunSqliteDatabase } from './open-bun-sqlite-database.ts';
import type { HostRequest, HostResponse, KillPoint } from './types.ts';

// The host process of the spike. It keeps the library's store in `pi.db`, a file of its own, and
// nixie's event log in `nixie.db` behind nixie's writer. After each of the library's commits it
// copies the new entries into the log as records, one write transaction per copy, and it skips an
// entry whose ID the log already holds. It also runs the scenario's tools, and it holds a call at
// the kill point named in `KILL_POINT` so the runner can kill a process there.
const folder = process.argv[2];

if (folder === undefined) {
  throw new Error('pass the folder that holds the 2 database files');
}

const killPoint = (process.env['KILL_POINT'] ?? 'none') as KillPoint | 'HOLD';
const hasFence = process.env['FENCE'] === 'on';
const firedPath = join(folder, 'fired');

const database = openBunSqliteDatabase(join(folder, 'pi.db'));
const library = await loadLibrary();
const storage: Storage = await library.sqlite.SqliteStorage.open(database);
const reader = new Database(join(folder, 'pi.db'), { readonly: true });

const writer = await startWriter({ dataDir: folder });
const deploymentKey = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(7), 'AES-KW', false, [
  'wrapKey',
  'unwrapKey',
]);
const log: Log = { writer, deploymentKey, projections: logProjections };

await withWriteTransaction(writer, async (tx) => {
  await tx.executeQuery(
    CompiledQuery.raw(
      `CREATE TABLE IF NOT EXISTS spike_copied (
         entry_id INTEGER PRIMARY KEY,
         sequence INTEGER NOT NULL,
         digest TEXT NOT NULL
       ) STRICT`,
    ),
  );
});

await copyEntries();

let newestHolder = 0;

const server = createServer((socket) => {
  newestHolder += 1;
  const holder = newestHolder;
  const read = makeFrameReader((frame) => {
    const request = frame as HostRequest;

    answerCall(request, holder, socket).then(
      (value) => writeFrame(socket, { id: request.id, ok: true, value } satisfies HostResponse),
      (error: unknown) =>
        writeFrame(socket, {
          id: request.id,
          ok: false,
          name: error instanceof Error ? error.name : 'Error',
          message: error instanceof Error ? error.message : String(error),
        } satisfies HostResponse),
    );
  });

  socket.on('data', read);
  socket.on('error', () => socket.destroy());
});

await new Promise<void>((resolve, reject) => {
  server.once('error', reject);
  server.listen(join(folder, 'store.sock'), resolve);
});
console.log('ready');

// Marks the kill point as reached, once for the folder, and says whether this call marked it.
function markKillPoint(point: KillPoint | 'HOLD'): boolean {
  if (killPoint === point && !existsSync(firedPath)) {
    writeFileSync(firedPath, point);

    return true;
  }

  return false;
}

function holdForever(): Promise<never> {
  return new Promise<never>(() => undefined);
}

const contextMethods = new Set([
  'conversation',
  'scanConversations',
  'entry',
  'findLatestHeadMarker',
  'scanEntries',
  'task',
  'scanTasks',
  'submission',
  'scanSubmissions',
  'submissionByRequest',
  'findDocument',
  'document',
  'scanDocuments',
]);

async function answerCall(request: HostRequest, holder: number, socket: Socket): Promise<unknown> {
  if (request.method === 'runTool') {
    const [name, args] = request.args as [string, Record<string, string>];

    return await runTool(name, args, holder);
  }

  if (request.method === 'note') {
    const [file, line] = request.args as [string, string];
    appendFileSync(join(folder!, file), `${line}\n`);

    return undefined;
  }

  // with the fence on, the host answers the storage calls of the newest connection only
  if (hasFence && holder !== newestHolder) {
    appendFileSync(join(folder!, 'refused'), `${request.method} from holder ${holder}\n`);

    throw new Error(`holder ${holder} is stale: holder ${newestHolder} has the store`);
  }

  if (request.method === 'commit') {
    const [batches] = request.args as [Parameters<Storage['commit']>[0]];

    return await commitBatches(batches, holder, socket);
  }

  if (request.method === 'mintId') {
    return await storage.mintId();
  }

  if (request.method === 'close') {
    return undefined;
  }

  if (contextMethods.has(request.method)) {
    const method = Reflect.get(storage, request.method) as (...args: unknown[]) => Promise<unknown>;

    return await method.call(storage, ...request.args, BACKGROUND_CONTEXT);
  }

  throw new Error(`no host method named ${request.method}`);
}

interface CommitShape {
  readonly hasAssistant: boolean;
  readonly hasIntent: boolean;
  readonly hasResult: boolean;
  readonly hasEntry: boolean;
  readonly summary: string;
}

function describeCommit(batches: readonly (readonly StorageWrite[])[]): CommitShape {
  const writes = batches.flat();
  const entries = writes.flatMap((write) => (write.type === 'entry' ? [write.value] : []));
  const tasks = writes.flatMap((write) => (write.type === 'task' ? [JSON.stringify(write.value)] : []));
  const parts = writes.map((write) => {
    if (write.type === 'entry') {
      return `entry:${write.value.kind}`;
    }

    if (write.type === 'task') {
      const text = JSON.stringify(write.value);
      const phase = /"phase":"([a-z-]+)"/u.exec(text)?.[1] ?? '';

      return `task:${write.value.kind}:${write.value.state.status}${phase === '' ? '' : `:${phase}`}`;
    }

    if (write.type === 'document.create' || write.type === 'document.copy') {
      return `${write.type}:${write.record.kind}`;
    }

    return write.type;
  });

  return {
    hasAssistant: entries.some((entry) => entry.kind === 'pi.assistant'),
    hasIntent: tasks.some((task) => task.includes('"kind":"pi.tool"') && task.includes('"phase":"execute"')),
    hasResult: entries.some((entry) => entry.kind === 'pi.tool-result'),
    hasEntry: entries.length > 0,
    summary: `${batches.length} batch: ${parts.join(' ')}`,
  };
}

async function commitBatches(
  batches: Parameters<Storage['commit']>[0],
  holder: number,
  socket: Socket,
): Promise<unknown> {
  const shape = describeCommit(batches);
  appendFileSync(join(folder!, 'commits'), `holder ${holder}: ${shape.summary}\n`);

  // a kill "before" a commit holds the commit unapplied. When the guest dies, its socket closes
  // and the commit is dropped, as if the guest had never sent it.
  if (
    (shape.hasAssistant && markKillPoint('K4')) ||
    (shape.hasIntent && markKillPoint('K5')) ||
    (shape.hasResult && markKillPoint('K7'))
  ) {
    await new Promise<void>((resolve) => {
      socket.once('close', resolve);
    });

    throw new Error('the commit was dropped at a kill point');
  }

  const receipts: [number, unknown][] = [];
  const result = await storage.commit(
    batches,
    (index, seq) => {
      receipts.push([index, seq]);
    },
    BACKGROUND_CONTEXT,
  );

  if (shape.hasEntry && markKillPoint('KC')) {
    await holdForever();
  }

  await copyEntries();

  // a kill "after" a commit holds the answer, so the guest takes no further step. The point is
  // marked only once the other 2 lookups have started, and both are held, so neither has returned.
  if (shape.hasResult && killPoint === 'K8' && !existsSync(firedPath)) {
    for (let waitedMs = 0; waitedMs < 5000 && !haveOtherLookupsStarted(); waitedMs += 20) {
      await Bun.sleep(20);
    }

    if (!haveOtherLookupsStarted()) {
      writeFileSync(join(folder!, 'gate-failure'), 'lookup_b and lookup_c had not both started within 5 s of the first result');
    }

    markKillPoint('K8');
    await holdForever();
  }

  return { result, receipts };
}

interface EntryRow {
  readonly id: number;
  readonly conversation_id: number;
  readonly record: string;
}

// Copies each entry the log lacks, lowest ID first. Each copy is one write transaction that checks
// the entry's ID first, so a copy that runs twice writes one record.
async function copyEntries(): Promise<void> {
  const tables = reader.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE name = 'entries'").all();

  if (tables.length === 0) {
    return;
  }

  const entries = reader.query<EntryRow, []>('SELECT id, conversation_id, record FROM entries ORDER BY id').all();

  for (const entry of entries) {
    const digest = new Bun.CryptoHasher('sha256').update(entry.record).digest('hex');
    const outcome = await withWriteTransaction(writer, async (tx) => {
      const held = await tx.executeQuery<{ digest: string }>(
        CompiledQuery.raw('SELECT digest FROM spike_copied WHERE entry_id = ?', [entry.id]),
      );
      const [copied] = held.rows;

      if (copied !== undefined) {
        return copied.digest === digest ? 'held' : 'differs';
      }

      const record: { kind: string; byTaskId?: number } = JSON.parse(entry.record);
      const [written] = await writeRecordsInTransaction(tx, log, [
        {
          kind: 'pi_entry',
          thread: `pi-conversation-${entry.conversation_id}`,
          definitions: { snapshotHash: 'sha256:spike' },
          payload: { entryID: entry.id, entryKind: record.kind },
          erasable: { record: entry.record },
        },
      ]);
      await tx.executeQuery(
        CompiledQuery.raw('INSERT INTO spike_copied (entry_id, sequence, digest) VALUES (?, ?, ?)', [
          entry.id,
          written?.sequence ?? 0,
          digest,
        ]),
      );

      return 'copied';
    });

    if (outcome !== 'held') {
      appendFileSync(join(folder!, 'copies'), `${entry.id} ${outcome}\n`);
    }
  }
}

function haveOtherLookupsStarted(): boolean {
  const path = join(folder!, 'tool-runs');
  const runs = existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n') : [];

  return runs.includes('lookup_b') && runs.includes('lookup_c');
}

function countToolRuns(): number {
  const path = join(folder!, 'tool-runs');

  return existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n').length : 0;
}

// Runs one of the scenario's tools: it records the run, then answers. The record is the host's
// count of how often each tool ran.
async function runTool(name: string, args: Record<string, string>, holder: number): Promise<string> {
  appendFileSync(join(folder!, 'tool-runs'), `${name}\n`);

  if (killPoint === 'K6' && !existsSync(firedPath)) {
    // holds every lookup, and marks the point once all 3 are running
    if (countToolRuns() >= 3) {
      markKillPoint('K6');
    }

    await holdForever();
  }

  // holds the second and third lookup, so the first result is stored alone
  if (killPoint === 'K8' && !existsSync(firedPath) && name !== 'lookup_a') {
    await holdForever();
  }

  // holds the first holder's second and third lookup until the runner writes the `release` file,
  // so a second holder can take the store while the first is still alive
  if (killPoint === 'HOLD' && holder === 1 && name !== 'lookup_a') {
    while (!existsSync(join(folder!, 'release'))) {
      await Bun.sleep(20);
    }
  }

  await Bun.sleep(30);

  return name === 'write_note' ? `noted: ${args['text']}` : `${name} of ${args['key']} is ${name.at(-1)}-1`;
}
