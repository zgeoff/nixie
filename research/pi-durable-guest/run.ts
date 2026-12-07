import { Database } from 'bun:sqlite';
import { existsSync, readFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

interface Scenario {
  readonly name: string;
  readonly killAt: 'none' | 'tool' | 'model';
  readonly target: 'none' | 'guest' | 'host';
  readonly toolReplay: 'safe' | 'unsafe';
}

interface Outcome {
  readonly scenario: string;
  readonly settled: string;
  readonly guestStarts: number;
  readonly toolRuns: number;
  readonly modelCalls: number;
  readonly entriesAtKill: string;
  readonly entries: string;
  readonly toolResult: string;
  readonly answers: number;
  readonly entryRows: number;
  readonly eventRows: number;
}

const scenarios: readonly Scenario[] = [
  { name: 'no kill', killAt: 'none', target: 'none', toolReplay: 'unsafe' },
  { name: 'guest killed in a tool', killAt: 'tool', target: 'guest', toolReplay: 'unsafe' },
  { name: 'guest killed in a replay-safe tool', killAt: 'tool', target: 'guest', toolReplay: 'safe' },
  { name: 'guest killed in a model answer', killAt: 'model', target: 'guest', toolReplay: 'unsafe' },
  { name: 'host killed in a tool', killAt: 'tool', target: 'host', toolReplay: 'unsafe' },
  { name: 'host killed in a replay-safe tool', killAt: 'tool', target: 'host', toolReplay: 'safe' },
  { name: 'host killed in a model answer', killAt: 'model', target: 'host', toolReplay: 'unsafe' },
];

const here = import.meta.dir;
const outcomes: Outcome[] = [];

for (const scenario of scenarios) {
  outcomes.push(await runScenario(scenario));
}

console.table(outcomes);

// Runs one turn to its end. It kills the named process once, when the guest reaches the kill
// point, then starts the dead processes again until the guest reports how the input settled.
async function runScenario(scenario: Scenario): Promise<Outcome> {
  const folder = await mkdtemp(join(tmpdir(), 'pi-durable-guest-'));
  const env = { ...process.env, KILL_AT: scenario.killAt, TOOL_REPLAY: scenario.toolReplay };
  let host = await startHost(folder);
  let settled = 'never';
  let guestStarts = 0;
  let hasKilled = scenario.target === 'none';
  let entriesAtKill = '';

  while (settled === 'never' && guestStarts < 8) {
    guestStarts += 1;
    const guest = Bun.spawn(['bun', join(here, 'run-guest.ts'), folder], {
      env,
      stdout: 'pipe',
      stderr: 'inherit',
    });

    if (!hasKilled) {
      const fired = await waitForFile(join(folder, 'fired'), guest.exited);

      if (fired) {
        // The tool holds its call open for 3 s, and the model answer streams for about 4 s. The
        // library stores a streamed answer within 1 s, so the later kill finds a partial answer.
        await Bun.sleep(scenario.killAt === 'model' ? 1500 : 400);
        hasKilled = true;

        if (scenario.target === 'guest') {
          guest.kill('SIGKILL');
          await guest.exited;
          entriesAtKill = describeEntries(readRecords(folder));
        } else {
          host.kill('SIGKILL');
          await host.exited;
          entriesAtKill = describeEntries(readRecords(folder));
          await guest.exited;
          host = await startHost(folder);
        }
      }
    }

    const output = await new Response(guest.stdout).text();
    await guest.exited;
    const line = output.trim().split('\n').findLast((text) => text.startsWith('{'));

    if (guest.exitCode === 0 && line !== undefined) {
      settled = line;
    }
  }

  host.kill('SIGKILL');
  await host.exited;

  const records = readRecords(folder);
  const db = new Database(join(folder, 'nixie.db'), { readonly: true });
  const eventRows =
    db.query<{ n: number }, []>('SELECT count(*) AS n FROM spike_events').get()?.n ?? 0;
  db.close();
  const toolResult = records.find((record) => record.kind === 'pi.tool-result')?.model?.[0];

  const outcome: Outcome = {
    scenario: scenario.name,
    settled,
    guestStarts,
    toolRuns: countLines(join(folder, 'tool-runs')),
    modelCalls: countLines(join(folder, 'model-calls')),
    entriesAtKill,
    entries: describeEntries(records),
    toolResult: describeToolResult(toolResult),
    answers: records.filter((record) => record.model?.[0]?.stopReason === 'stop').length,
    entryRows: records.length,
    eventRows,
  };

  await rm(folder, { recursive: true, force: true });

  return outcome;
}

interface StoredRecord {
  readonly kind: string;
  readonly model?: readonly { readonly stopReason?: string; readonly isError?: boolean }[];
}

function readRecords(folder: string): StoredRecord[] {
  const db = new Database(join(folder, 'nixie.db'), { readonly: true });
  const records = db
    .query<{ record: string }, []>('SELECT record FROM pi_entries ORDER BY id')
    .all()
    .map((row): StoredRecord => JSON.parse(row.record));
  db.close();

  return records;
}

function describeToolResult(result: { readonly isError?: boolean } | undefined): string {
  if (result === undefined) {
    return 'missing';
  }

  return result.isError === true ? 'error' : 'ok';
}

function describeEntries(records: readonly StoredRecord[]): string {
  return records
    .map((record) => {
      const stop = record.model?.[0]?.stopReason;

      return stop === undefined ? record.kind.replace('pi.', '') : `assistant(${stop})`;
    })
    .join(' ');
}

async function startHost(folder: string): Promise<Bun.Subprocess<'ignore', 'pipe', 'inherit'>> {
  await rm(join(folder, 'store.sock'), { force: true });
  const host = Bun.spawn(
    ['bun', '--define', 'NIXIE_TEST_BUILD=false', join(here, 'run-host.ts'), folder],
    { stdout: 'pipe', stderr: 'inherit' },
  );
  const reader = host.stdout.getReader();
  await reader.read();
  reader.releaseLock();

  return host;
}

async function waitForFile(path: string, stop: Promise<unknown>): Promise<boolean> {
  let hasStopped = false;
  void stop.then(() => {
    hasStopped = true;
  });

  while (!hasStopped) {
    if (existsSync(path)) {
      return true;
    }

    await Bun.sleep(20);
  }

  return existsSync(path);
}

function countLines(path: string): number {
  return existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n').length : 0;
}
