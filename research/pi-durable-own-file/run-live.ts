import { Database } from 'bun:sqlite';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readLines } from './read-store.ts';
import { type Env, readGuestEnd, startGuest, startHost, stopProcess } from './spawn-pair.ts';

// The rows that need a real model: what each request reads from the provider's prompt cache in a
// turn nobody kills, across a kill and a new guest process, and on the first request of a new
// guest process. Pass `claude` or `plan`, then the rows to measure. Each row sends real requests,
// so the script prints how many it sent. The credential comes in the environment of this one
// command and goes to the guest the same way.
const [target, ...rows] = process.argv.slice(2);
const runsFolder = join(import.meta.dir, 'runs');
const isPlan = target === 'plan';
const base: Env = {
  LIVE: 'on',
  PROVIDER: isPlan ? 'openai-codex' : 'anthropic',
  MODEL_ID: isPlan ? 'gpt-6-luna' : 'claude-haiku-5-5',
  MODEL_URL: isPlan ? 'http://127.0.0.1:18789/codex-plan' : 'https://api.anthropic.com',
  MAX_RETRIES: '0',
};
const turnText =
  'Call lookup_a with key alpha, lookup_b with key beta and lookup_c with key gamma, all three in one step. ' +
  'When you have the three results, call write_note alone with the three values. Then answer in one short sentence.';

// Long enough that a provider caches it, and new for each folder, so no row reads what another
// row wrote.
function writeInstructions(): string {
  const lines = Array.from(
    { length: 700 },
    (_, index) => `Rule ${index + 1}: the value of shelf ${index + 1} is recorded under the code ${(index * 7919) % 10_007}.`,
  );

  return `You are the scenario agent of run ${crypto.randomUUID()}. Do exactly what the user asks.\n${lines.join('\n')}`;
}

interface Usage {
  readonly input?: number;
  readonly output?: number;
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
}

interface AnswerRow {
  readonly stopReason: string;
  readonly error?: string;
  readonly usage: Usage;
}

function readAnswers(folder: string): AnswerRow[] {
  if (!existsSync(join(folder, 'pi.db'))) {
    return [];
  }

  const db = new Database(join(folder, 'pi.db'), { readonly: true });
  const records = db.query<{ record: string }, []>('SELECT record FROM entries ORDER BY id').all();
  db.close();

  return records.flatMap(({ record }) => {
    const entry: { kind: string; model?: { stopReason?: string; errorMessage?: string; usage?: Usage }[] } = JSON.parse(record);
    const [message] = entry.model ?? [];

    if (entry.kind !== 'pi.assistant' || message === undefined) {
      return [];
    }

    const { input, output, cacheRead, cacheWrite } = message.usage ?? {};

    return [
      {
        stopReason: message.stopReason ?? '',
        ...(message.errorMessage === undefined ? {} : { error: message.errorMessage.slice(0, 300) }),
        usage: { input, output, cacheRead, cacheWrite },
      },
    ];
  });
}

function countRuns(folder: string): Record<string, number> {
  const counts: Record<string, number> = {};

  for (const name of readLines(join(folder, 'tool-runs'))) {
    counts[name] = (counts[name] ?? 0) + 1;
  }

  return counts;
}

function describeFolder(folder: string) {
  const requests = readLines(join(folder, 'requests')).map((line): unknown => JSON.parse(line));

  return { requestsSent: requests.length, answers: readAnswers(folder), toolRuns: countRuns(folder), requests };
}

async function waitForFile(path: string, limitMs: number): Promise<boolean> {
  const endAtMs = Date.now() + limitMs;

  while (!existsSync(path) && Date.now() < endAtMs) {
    await Bun.sleep(50);
  }

  return existsSync(path);
}

// One whole turn in one guest, then one short turn in a second guest process on the same store.
async function measureTurnThenNewGuest(env: Env): Promise<unknown> {
  const folder = await mkdtemp(join(tmpdir(), 'pi-own-file-live-'));
  const shared = { ...base, ...env, INSTRUCTIONS: writeInstructions() };
  const host = await startHost(folder, shared);
  const first = await readGuestEnd(startGuest(folder, { ...shared, TURN_TEXT: turnText }), 120_000);
  const afterFirst = describeFolder(folder);
  const second = await readGuestEnd(
    startGuest(folder, { ...shared, TURN_ID: 'turn-2', TURN_TEXT: 'Reply with the single word done. Call no tool.' }),
    120_000,
  );
  const result = {
    firstGuest: { settled: first.settled, stderr: first.stderr.slice(0, 600) },
    secondGuest: { settled: second.settled, stderr: second.stderr.slice(0, 600) },
    requestsInFirstGuest: afterFirst.requestsSent,
    ...describeFolder(folder),
  };
  await stopProcess(host);

  return result;
}

// One turn whose guest is killed after every tool result is stored, before the next request
// leaves, and a second guest process that finishes it.
async function measureKillAndResume(env: Env): Promise<unknown> {
  const folder = await mkdtemp(join(tmpdir(), 'pi-own-file-live-'));
  const shared = { ...base, ...env, INSTRUCTIONS: writeInstructions(), TURN_TEXT: turnText };
  const host = await startHost(folder, shared);
  const first = startGuest(folder, { ...shared, KILL_POINT: 'K9' });
  const isReached = await waitForFile(join(folder, 'fired'), 120_000);
  await stopProcess(first);
  const requestsBeforeKill = readLines(join(folder, 'requests')).length;
  const second = await readGuestEnd(startGuest(folder, shared), 120_000);
  const result = {
    killPointReached: isReached,
    requestsBeforeKill,
    secondGuest: { settled: second.settled, stderr: second.stderr.slice(0, 600) },
    ...describeFolder(folder),
  };
  await stopProcess(host);

  return result;
}

// One short turn, to see whether a request gets an answer at all.
async function measureOneRequest(env: Env): Promise<unknown> {
  const folder = await mkdtemp(join(tmpdir(), 'pi-own-file-live-'));
  const shared = { ...base, ...env, INSTRUCTIONS: 'You are the scenario agent.' };
  const host = await startHost(folder, shared);
  const guest = await readGuestEnd(
    startGuest(folder, { ...shared, TURN_TEXT: 'Reply with the single word done. Call no tool.' }),
    60_000,
  );
  const result = { guest: { settled: guest.settled, stderr: guest.stderr.slice(0, 600) }, ...describeFolder(folder) };
  await stopProcess(host);

  return result;
}

const measures: Record<string, () => Promise<unknown>> = {
  turn: () => measureTurnThenNewGuest({}),
  // with no retry left, the library settles a killed turn as `interrupted` and sends nothing more
  'kill-retries0': () => measureKillAndResume({}),
  kill: () => measureKillAndResume({ MAX_RETRIES: '1' }),
  'turn-threads-off': () => measureTurnThenNewGuest({ THREADS: 'off' }),
  // the provider's own request, with no change on its way to the gateway
  'sign-in-direct': () => measureOneRequest({ PLAN_SHIM: 'off' }),
  // the address and the bearer changed, the body still compressed
  'sign-in-compressed': () => measureOneRequest({ PLAN_UNZIP: 'off' }),
  'sign-in': () => measureOneRequest({}),
};

mkdirSync(runsFolder, { recursive: true });

for (const row of rows) {
  const result = await measures[row]?.();
  writeFileSync(join(runsFolder, `live-${target}-${row}.json`), JSON.stringify(result, null, 2));
  console.log(row, JSON.stringify(result, null, 2));
}

process.exit(0);
