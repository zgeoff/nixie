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
  readonly entries: string;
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
        // the kill point holds for 3 s, and the model answer streams for about 2 s
        await Bun.sleep(400);
        hasKilled = true;

        if (scenario.target === 'guest') {
          guest.kill('SIGKILL');
        } else {
          host.kill('SIGKILL');
          await host.exited;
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

  const db = new Database(join(folder, 'store.db'), { readonly: true });
  const records = db
    .query<{ record: string }, []>('SELECT record FROM pi_entries ORDER BY id')
    .all()
    .map((row): { kind: string; model?: { role: string; stopReason?: string }[] } =>
      JSON.parse(row.record),
    );
  const eventRows = db.query<{ n: number }, []>('SELECT count(*) AS n FROM events').get()?.n ?? 0;
  db.close();

  const outcome: Outcome = {
    scenario: scenario.name,
    settled,
    guestStarts,
    toolRuns: countLines(join(folder, 'tool-runs')),
    modelCalls: countLines(join(folder, 'model-calls')),
    entries: records
      .map((record) => {
        const stop = record.model?.[0]?.stopReason;

        return stop === undefined ? record.kind.replace('pi.', '') : `assistant(${stop})`;
      })
      .join(' '),
    answers: records.filter((record) => record.model?.[0]?.stopReason === 'stop').length,
    entryRows: records.length,
    eventRows,
  };

  await rm(folder, { recursive: true, force: true });

  return outcome;
}

async function startHost(folder: string): Promise<Bun.Subprocess<'ignore', 'pipe', 'inherit'>> {
  await rm(join(folder, 'store.sock'), { force: true });
  const host = Bun.spawn(['bun', join(here, 'run-host.ts'), folder], {
    stdout: 'pipe',
    stderr: 'inherit',
  });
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
