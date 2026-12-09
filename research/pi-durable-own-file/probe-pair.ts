import { Database } from 'bun:sqlite';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { logProjections } from '../../modules/log/src/record/log-projections.ts';
import { readRecords } from '../../modules/log/src/record/read-records.ts';
import { removeRecordKey } from '../../modules/log/src/record/remove-record-key.ts';
import type { Log } from '../../modules/log/src/types.ts';
import { startWriter } from '../../modules/log/src/writer/start-writer.ts';
import { countMissing, describeEntries, readCopiedIDs, readEntries, readLines } from './read-store.ts';
import { type Env, readGuestEnd, startGuest, startHost, stopProcess } from './spawn-pair.ts';
import { startScriptedModel } from './start-scripted-model.ts';

// The measurements of this design that need the host and the guest as 2 processes: a stale guest,
// an erased entry, a restored pair of files, and an upgrade of the library. Pass the probe's name.
const probes: Record<string, () => Promise<unknown>> = {
  stale: probeStaleGuest,
  erase: probeErasure,
  backup: probeRestoredPair,
  upgrade: probeUpgrade,
};
const runsFolder = join(import.meta.dir, 'runs');
mkdirSync(runsFolder, { recursive: true });

function countRuns(folder: string): Record<string, number> {
  const counts: Record<string, number> = {};

  for (const line of readLines(join(folder, 'tool-runs'))) {
    counts[line] = (counts[line] ?? 0) + 1;
  }

  return counts;
}

async function waitUntil(check: () => boolean, limitMs: number): Promise<boolean> {
  for (let waitedMs = 0; waitedMs < limitMs; waitedMs += 25) {
    if (check()) {
      return true;
    }

    await Bun.sleep(25);
  }

  return check();
}

// Leaves the first guest alive with 2 tools still running, lets a second guest take the same
// conversation and finish the turn, then lets the first guest's tools return, so the first guest
// writes after the second took over. It runs once with no fence and once with the host's fence.
async function probeStaleGuest(): Promise<unknown> {
  const results: Record<string, unknown> = {};

  for (const fence of ['off', 'on']) {
    const folder = await mkdtemp(join(tmpdir(), 'pi-own-file-stale-'));
    const model = startScriptedModel();
    const env: Env = { KILL_POINT: 'HOLD', FENCE: fence, MODEL_URL: model.url };
    const host = await startHost(folder, env);
    const first = startGuest(folder, env);
    const firstEnd = readGuestEnd(first, 30_000);
    await waitUntil(() => readLines(join(folder, 'commits')).some((line) => line.includes('entry:pi.tool-result')), 20_000);
    const entriesAtTakeover = describeEntries(folder);

    const second = startGuest(folder, env);
    const secondEnd = await readGuestEnd(second, 60_000);
    const commitsAtRelease = readLines(join(folder, 'commits')).length;
    const entriesBeforeRelease = describeEntries(folder);
    writeFileSync(join(folder, 'release'), 'x');
    await Promise.race([first.exited, Bun.sleep(8000)]);
    const firstStillAlive = first.exitCode === null;
    first.kill('SIGKILL');
    const firstResult = await firstEnd;

    results[`fence ${fence}`] = {
      entriesAtTakeover,
      secondGuest: secondEnd.settled,
      entriesBeforeRelease,
      entriesAfterRelease: describeEntries(folder),
      firstGuestStillAliveAfterRelease: firstStillAlive,
      firstGuest: { exitCode: firstResult.exitCode, settled: firstResult.settled, stderr: firstResult.stderr.slice(-300) },
      firstGuestCommitsAfterTakeover: readLines(join(folder, 'commits'))
        .slice(commitsAtRelease)
        .filter((line) => line.startsWith('holder 1:')),
      firstGuestCommitsWhileSecondRan: countHolderCommitsAfterTakeover(readLines(join(folder, 'commits')).slice(0, commitsAtRelease)),
      refusedCalls: readLines(join(folder, 'refused')),
      toolRuns: countRuns(folder),
      modelRequests: model.requests.map((request) => `${request.call}:${request.kind}`),
      missingFromLog: countMissing(folder),
    };

    await stopProcess(host);
    await model.stop();
    await rm(folder, { recursive: true, force: true });
  }

  return results;
}

function countHolderCommitsAfterTakeover(commits: readonly string[]): number {
  const takeover = commits.findIndex((line) => line.startsWith('holder 2:'));

  return takeover === -1 ? 0 : commits.slice(takeover).filter((line) => line.startsWith('holder 1:')).length;
}

async function runTurn(folder: string, env: Env): Promise<string> {
  const guest = startGuest(folder, env);
  const end = await readGuestEnd(guest);

  return end.settled === '' ? `exit ${end.exitCode}: ${end.stderr.slice(-300)}` : end.settled;
}

const MARKER = 'lookup_b of beta is b-1';

function countMarkerRows(folder: string, marker: string): Record<string, number> {
  const db = new Database(join(folder, 'pi.db'), { readonly: true });
  const counts: Record<string, number> = {};

  for (const [table, column] of [
    ['entries', 'record'],
    ['tasks', 'record'],
    ['submissions', 'record'],
    ['documents', 'record'],
    ['document_revisions', 'content'],
  ]) {
    counts[table!] =
      db.query<{ n: number }, [string]>(`SELECT count(*) AS n FROM ${table} WHERE ${column} LIKE ?`).get(`%${marker}%`)?.n ?? 0;
  }

  db.close();

  return counts;
}

function countMarkerInFiles(folder: string, prefix: string, marker: string): number {
  return readdirSync(folder)
    .filter((name) => name.startsWith(prefix))
    .reduce((sum, name) => sum + (readFileSync(join(folder, name)).toString('latin1').split(marker).length - 1), 0);
}

// Erases the log's copy of one entry, a tool result, and shows what the library's file still
// holds. Then it overwrites the text in the library's file by hand and runs a second turn.
async function probeErasure(): Promise<unknown> {
  const folder = await mkdtemp(join(tmpdir(), 'pi-own-file-erase-'));
  const model = startScriptedModel();
  const env: Env = { MODEL_URL: model.url };
  let host = await startHost(folder, env);
  const firstTurn = await runTurn(folder, env);
  await stopProcess(host);

  const entry = readEntries(folder).find((candidate) => JSON.stringify(candidate.model).includes(MARKER));
  const before = {
    rowsInLibraryFile: countMarkerRows(folder, MARKER),
    bytesInLibraryFile: countMarkerInFiles(folder, 'pi.db', MARKER),
    bytesInLogFile: countMarkerInFiles(folder, 'nixie.db', MARKER),
  };

  const writer = await startWriter({ dataDir: folder });
  const deploymentKey = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(7), 'AES-KW', false, [
    'wrapKey',
    'unwrapKey',
  ]);
  const log: Log = { writer, deploymentKey, projections: logProjections };
  const copies = new Database(join(folder, 'nixie.db'), { readonly: true });
  const copied = copies
    .query<{ sequence: number }, [number]>('SELECT sequence FROM spike_copied WHERE entry_id = ?')
    .get(entry?.id ?? 0);
  const keyRow = copies
    .query<{ key_id: string | null }, [number]>('SELECT key_id FROM records WHERE sequence = ?')
    .get(copied?.sequence ?? 0);
  copies.close();
  const [readBefore] = await readRecords(log, { afterSequence: 0, sequences: [copied?.sequence ?? 0] });
  await removeRecordKey(log, keyRow?.key_id ?? '');
  const [readAfter] = await readRecords(log, { afterSequence: 0, sequences: [copied?.sequence ?? 0] });
  await writer.stop();

  const afterLogErasure = {
    logRecordBefore: readBefore?.record.erasable.status,
    logRecordAfter: readAfter?.record.erasable.status,
    rowsInLibraryFile: countMarkerRows(folder, MARKER),
    bytesInLibraryFile: countMarkerInFiles(folder, 'pi.db', MARKER),
  };

  // the library has no call that deletes or rewrites an entry, so this writes its tables by hand
  const db = new Database(join(folder, 'pi.db'));

  for (const [table, column] of [
    ['entries', 'record'],
    ['tasks', 'record'],
    ['document_revisions', 'content'],
  ]) {
    db.query(`UPDATE ${table} SET ${column} = replace(${column}, ?, '[erased]') WHERE ${column} LIKE ?`).run(MARKER, `%${MARKER}%`);
  }

  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  const bytesBeforeVacuum = countMarkerInFiles(folder, 'pi.db', MARKER);
  db.exec('VACUUM');
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  db.close();

  const afterHandEdit = {
    rowsInLibraryFile: countMarkerRows(folder, MARKER),
    bytesInLibraryFileBeforeVacuum: bytesBeforeVacuum,
    bytesInLibraryFileAfterVacuum: countMarkerInFiles(folder, 'pi.db', MARKER),
  };

  host = await startHost(folder, env);
  const requestsBefore = model.requests.length;
  const secondTurn = await runTurn(folder, { ...env, TURN_ID: 'turn-2', TURN_TEXT: 'Do the same again.' });
  await stopProcess(host);
  const laterBodies = model.requests.slice(requestsBefore).map((request) => JSON.stringify(request.body));
  const result = {
    firstTurn,
    erasedEntry: entry?.id,
    before,
    afterLogErasure,
    afterHandEdit,
    secondTurn,
    secondTurnRequests: model.requests.slice(requestsBefore).map((request) => `${request.call}:${request.kind}`),
    // the first request of turn 2 is a full one, so it carries the history of turn 1
    firstRequestOfSecondTurnHasTheText: laterBodies[0]?.includes(MARKER),
    firstRequestOfSecondTurnHasTheErasedMark: laterBodies[0]?.includes('[erased]'),
    copiesThatDiffer: [...new Set(readLines(join(folder, 'copies')).filter((line) => line.endsWith('differs')))],
  };

  await model.stop();
  await rm(folder, { recursive: true, force: true });

  return result;
}

function skipSocket(source: string): boolean {
  return !source.endsWith('store.sock');
}

async function restorePair(libraryFrom: string, logFrom: string): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), 'pi-own-file-restored-'));
  await cp(logFrom, folder, { recursive: true, filter: skipSocket });

  for (const name of readdirSync(folder).filter((file) => file.startsWith('pi.db'))) {
    await rm(join(folder, name));
  }

  for (const name of readdirSync(libraryFrom).filter((file) => file.startsWith('pi.db'))) {
    await cp(join(libraryFrom, name), join(folder, name));
  }

  await rm(join(folder, 'fired'), { force: true });
  await rm(join(folder, 'copies'), { force: true });

  return folder;
}

function compareLogWithFile(folder: string): { entries: number; inLog: number; differ: string[] } {
  const entries = readEntries(folder);
  const copied = new Set(readCopiedIDs(folder));

  return {
    entries: entries.length,
    inLog: entries.filter((entry) => copied.has(entry.id)).length,
    differ: [...new Set(readLines(join(folder, 'copies')).filter((line) => line.endsWith('differs')))],
  };
}

// Takes a copy of the folder after turn 1, in the middle of turn 2 and after turn 2, then restores
// the library's file from one copy beside the log from another, and runs turn 2 again.
async function probeRestoredPair(): Promise<unknown> {
  const folder = await mkdtemp(join(tmpdir(), 'pi-own-file-backup-'));
  const copies = await mkdtemp(join(tmpdir(), 'pi-own-file-copies-'));
  const model = startScriptedModel();
  const env: Env = { MODEL_URL: model.url };
  const second: Env = { ...env, TURN_ID: 'turn-2', TURN_TEXT: 'Do the same again.' };

  let host = await startHost(folder, env);
  await runTurn(folder, env);
  await stopProcess(host);
  await cp(folder, join(copies, 'after-turn-1'), { recursive: true, filter: skipSocket });

  // turn 2 stops before its second model call, with the 3 lookups stored and the note not written
  host = await startHost(folder, { ...second, KILL_POINT: 'K9' });
  const held = startGuest(folder, { ...second, KILL_POINT: 'K9' });
  await waitUntil(() => existsSync(join(folder, 'fired')), 30_000);
  await Bun.sleep(300);
  await cp(folder, join(copies, 'mid-turn-2'), { recursive: true, filter: skipSocket });
  await stopProcess(held);
  await stopProcess(host);
  host = await startHost(folder, second);
  const secondTurn = await runTurn(folder, second);
  await stopProcess(host);
  await cp(folder, join(copies, 'after-turn-2'), { recursive: true, filter: skipSocket });
  const runsAfterTurn2 = countRuns(folder);

  const cases: Record<string, unknown> = { secondTurn, runsAfterTurn2, entriesAfterTurn2: describeEntries(folder) };

  for (const [name, libraryFrom, logFrom] of [
    ['library file older: after turn 1, log after turn 2', 'after-turn-1', 'after-turn-2'],
    ['library file older: mid turn 2, log after turn 2', 'mid-turn-2', 'after-turn-2'],
    ['library file newer: after turn 2, log after turn 1', 'after-turn-2', 'after-turn-1'],
  ] as const) {
    const restored = await restorePair(join(copies, libraryFrom), join(copies, logFrom));
    const runsBefore = countRuns(restored);
    const requestsBefore = model.requests.length;
    const entriesBefore = describeEntries(restored);
    const missingBefore = countMissing(restored);
    const restoredHost = await startHost(restored, second);
    const missingAfterHostStart = countMissing(restored);
    const settled = await runTurn(restored, second);
    await stopProcess(restoredHost);
    const runsAfter = countRuns(restored);

    cases[name] = {
      entriesAtRestore: entriesBefore,
      entriesMissingFromLogAtRestore: missingBefore,
      entriesMissingFromLogAfterHostStart: missingAfterHostStart,
      settled,
      toolsRunAgain: Object.fromEntries(
        Object.entries(runsAfter).map(([tool, count]) => [tool, count - (runsBefore[tool] ?? 0)]),
      ),
      modelRequests: model.requests.slice(requestsBefore).map((request) => `${request.call}:${request.kind}`),
      entriesAfter: describeEntries(restored),
      logAgainstFile: compareLogWithFile(restored),
    };
    await rm(restored, { recursive: true, force: true });
  }

  await model.stop();
  await rm(folder, { recursive: true, force: true });
  await rm(copies, { recursive: true, force: true });

  return cases;
}

// Writes the store with the version before the pinned one, kills both processes with work open,
// then opens the same files with the pinned version. One store has a tool call in flight, and the
// other has a model request waiting out its retry delay.
async function probeUpgrade(): Promise<unknown> {
  const results: Record<string, unknown> = {};

  for (const [name, point] of [
    ['a tool call in flight', 'K6'],
    ['a retry delay parked', 'K10'],
  ] as const) {
    const folder = await mkdtemp(join(tmpdir(), 'pi-own-file-upgrade-'));
    const model = startScriptedModel();
    const env: Env = { MODEL_URL: model.url, KILL_POINT: point };
    const old: Env = { ...env, LIB: 'old' };

    if (point === 'K10') {
      model.overloadsLeft = 1;
    }

    const oldHost = await startHost(folder, old);
    const oldGuest = startGuest(folder, old);
    const oldEnd = readGuestEnd(oldGuest, 60_000);

    if (point === 'K10') {
      await model.waitForEvent();
      await Bun.sleep(500);
    } else {
      await waitUntil(() => existsSync(join(folder, 'fired')), 30_000);
      await Bun.sleep(150);
    }

    await stopProcess(oldGuest);
    await stopProcess(oldHost);
    const tasksAtKill = readTaskStates(folder);
    const schemaBefore = readSchemaVersion(folder);

    const host = await startHost(folder, env);
    const settled = await runTurn(folder, env);
    await stopProcess(host);

    results[name] = {
      writtenBy: '1.7.0',
      openedBy: '1.8.0',
      oldGuestStderr: (await oldEnd).stderr.slice(-200),
      schemaBefore,
      schemaAfter: readSchemaVersion(folder),
      tasksAtKill,
      settled,
      toolRuns: countRuns(folder),
      modelRequests: model.requests.map((request) => `${request.call}:${request.kind}`),
      entries: describeEntries(folder),
      missingFromLog: countMissing(folder),
    };
    await model.stop();
    await rm(folder, { recursive: true, force: true });
  }

  return results;
}

function readTaskStates(folder: string): string[] {
  const db = new Database(join(folder, 'pi.db'), { readonly: true });
  const rows = db.query<{ kind: string; status: string }, []>('SELECT kind, status FROM tasks ORDER BY id').all();
  db.close();

  return rows.map((row) => `${row.kind}:${row.status}`);
}

function readSchemaVersion(folder: string): unknown {
  const db = new Database(join(folder, 'pi.db'), { readonly: true });

  try {
    return db.query('SELECT * FROM durable_schema').all();
  } catch {
    return db.query<{ name: string }, []>("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name);
  } finally {
    db.close();
  }
}

for (const name of process.argv.slice(2)) {
  const result = await probes[name]?.();
  writeFileSync(join(runsFolder, `probe-${name}.json`), JSON.stringify(result, null, 2));
  console.log(name, JSON.stringify(result, null, 2));
}

process.exit(0);
