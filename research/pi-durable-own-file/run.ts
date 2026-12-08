import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  countMissing,
  describeEntries,
  describeEntry,
  hasStoredPartial,
  readCopiedIDs,
  readEntries,
  readLastLine,
  readLines,
} from './read-store.ts';
import { type Guest, startHost as startHostProcess } from './spawn-pair.ts';
import { type ScriptedModel, type ScriptedRequest, startScriptedModel } from './start-scripted-model.ts';
import type { KillPoint } from './types.ts';

// Runs the shared scenario once per kill point and per process killed, against the scripted model,
// and writes one JSON object per row to `runs/`. Pass point names, such as `K3 K8`, to run a few.
type Target = 'G' | 'H' | 'none';

interface Row {
  readonly point: string;
  readonly killed: string;
  readonly toolRuns: string;
  readonly modelRequests: number;
  readonly requestsRepeated: number;
  readonly repeatedTokens: string;
  readonly promptStartsWithPrior: string;
  readonly requestKinds: string;
  readonly clientSaw: string;
  readonly logHolds: string;
  readonly usage: string;
  readonly outcome: string;
  readonly detail: Record<string, unknown>;
}

const here = import.meta.dir;
const runsFolder = join(here, 'runs');
mkdirSync(runsFolder, { recursive: true });

const points: readonly KillPoint[] = ['none', 'K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7', 'K8', 'K9', 'K10', 'K11', 'KC'];
const wanted = process.argv.slice(2);
const rows: Row[] = [];

for (const point of points) {
  if (wanted.length > 0 && !wanted.includes(point)) {
    continue;
  }

  const targets: readonly Target[] = point === 'none' ? ['none'] : point === 'KC' ? ['H'] : ['G', 'H'];

  for (const target of targets) {
    const row = await runRow(point, target);
    rows.push(row);
    writeFileSync(join(runsFolder, `${point}${process.env['ROW_SUFFIX'] ?? ''}-${target}.json`), JSON.stringify(row, null, 2));
    const { detail: _detail, ...shown } = row;
    console.log(JSON.stringify(shown));
  }
}

async function runRow(point: KillPoint, target: Target): Promise<Row> {
  const folder = await mkdtemp(join(tmpdir(), 'pi-own-file-'));
  const model = startScriptedModel();
  const env = { ...process.env, KILL_POINT: point, MODEL_URL: model.url };
  let killsLeft = point === 'none' ? 0 : point === 'K11' ? 6 : 1;

  if (point === 'K2' || point === 'K11') {
    model.stall = 'before-partial';
    model.stallsLeft = killsLeft;
  } else if (point === 'K3') {
    model.stall = 'after-partial';
    model.stallsLeft = 1;
  } else if (point === 'K10') {
    model.overloadsLeft = 1;
  }

  let host = await startHostProcess(folder, env);
  let settled = 'never';
  let guestStarts = 0;
  const atKill: Record<string, unknown>[] = [];
  const guestErrors: string[] = [];

  while (settled === 'never' && guestStarts < 12) {
    guestStarts += 1;
    const guest: Guest = Bun.spawn(['bun', join(here, 'run-guest.ts'), folder], {
      env,
      stdout: 'pipe',
      stderr: 'pipe',
    });
    const stderr = new Response(guest.stderr).text();

    if (killsLeft > 0 && (await waitForKillPoint(point, folder, model, guest))) {
      killsLeft -= 1;
      atKill.push({ entries: describeEntries(folder), clientSaw: readLastLine(join(folder, 'client-saw')), partialStored: hasStoredPartial(folder), missingFromLog: countMissing(folder) });

      if (target === 'G') {
        guest.kill('SIGKILL');
        await guest.exited;
      } else {
        host.kill('SIGKILL');
        await host.exited;
        await Promise.race([guest.exited, Bun.sleep(5000)]);
        guest.kill('SIGKILL');
        await guest.exited;
        host = await startHostProcess(folder, env);
      }

      await rm(join(folder, 'fired'), { force: true });

      if (killsLeft === 0) {
        writeFileSync(join(folder, 'fired'), 'done');
      }

      guestErrors.push((await stderr).trim());
      continue;
    }

    const finished = await Promise.race([guest.exited.then(() => true), Bun.sleep(90_000).then(() => false)]);

    if (!finished) {
      guest.kill('SIGKILL');
      await guest.exited;
      settled = 'stuck';
    }

    const output = await new Response(guest.stdout).text();
    guestErrors.push((await stderr).trim());
    const line = output.trim().split('\n').findLast((text) => text.startsWith('{'));

    if (guest.exitCode === 0 && line !== undefined) {
      settled = line;
    }
  }

  host.kill('SIGKILL');
  await host.exited;
  await model.stop();

  const row = buildRow({ point, target, folder, model, settled, guestStarts, atKill, guestErrors });
  await rm(folder, { recursive: true, force: true });

  return row;
}

// Waits until the scenario reaches the kill point, and says whether it did before the guest ended.
async function waitForKillPoint(point: KillPoint, folder: string, model: ScriptedModel, guest: Guest): Promise<boolean> {
  let hasExited = false;
  void guest.exited.then(() => {
    hasExited = true;
  });

  if (point === 'K2' || point === 'K3' || point === 'K10' || point === 'K11') {
    const event = await Promise.race([model.waitForEvent(), guest.exited.then(() => 'exited')]);

    if (event === 'exited') {
      return false;
    }

    if (point === 'K3') {
      // the library stores a partial answer within 1 s
      for (let waitedMs = 0; waitedMs < 3000 && !hasStoredPartial(folder); waitedMs += 50) {
        await Bun.sleep(50);
      }
    } else if (point === 'K10') {
      await Bun.sleep(500);
    }

    return true;
  }

  while (!hasExited) {
    if (existsSync(join(folder, 'fired'))) {
      await Bun.sleep(150);

      return true;
    }

    await Bun.sleep(20);
  }

  return false;
}

function normalizeMessages(messages: unknown): unknown[] {
  return JSON.parse(
    JSON.stringify(messages ?? [], (key, value: unknown) => {
      if (key === 'cache_control') {
        return undefined;
      }

      return key === 'content' && typeof value === 'string' ? [{ type: 'text', text: value }] : value;
    }),
  );
}

// Compares each full request with the full request before it: the same system prompt and tools, and
// the earlier messages as the start of the later ones, with the cache markers left out.
function comparePrompts(requests: readonly ScriptedRequest[]): string {
  const full = requests.filter((request) => request.kind === 'full');

  if (full.length < 2) {
    return 'n-a';
  }

  let failures = 0;

  for (let index = 1; index < full.length; index += 1) {
    const before = full[index - 1]!.body;
    const after = full[index]!.body;
    const earlier = normalizeMessages(before['messages']);
    const later = normalizeMessages(after['messages']);
    const isPrefix =
      JSON.stringify(normalizeMessages(before['system'])) === JSON.stringify(normalizeMessages(after['system'])) &&
      JSON.stringify(normalizeMessages(before['tools'])) === JSON.stringify(normalizeMessages(after['tools'])) &&
      earlier.every((message, position) => JSON.stringify(message) === JSON.stringify(later[position]));

    if (!isPrefix) {
      failures += 1;
    }
  }

  return failures === 0 ? 'yes' : `no (${failures} of ${full.length - 1})`;
}

interface RowInput {
  readonly point: KillPoint;
  readonly target: Target;
  readonly folder: string;
  readonly model: ScriptedModel;
  readonly settled: string;
  readonly guestStarts: number;
  readonly atKill: readonly Record<string, unknown>[];
  readonly guestErrors: readonly string[];
}

function buildRow(input: RowInput): Row {
  const { folder, model } = input;
  const toolRuns = readLines(join(folder, 'tool-runs'));
  const countRuns = (name: string) => toolRuns.filter((line) => line === name).length;
  const lastOfCall = new Map<string, ScriptedRequest>();

  for (const request of model.requests) {
    lastOfCall.set(request.call, request);
  }

  const repeated = model.requests.filter((request) => lastOfCall.get(request.call) !== request);
  const entries = readEntries(folder);
  const copied = new Set(readCopiedIDs(folder));
  const recorded = entries
    .flatMap((entry) => entry.model ?? [])
    .reduce(
      (sum, message) => ({ input: sum.input + (message.usage?.input ?? 0), output: sum.output + (message.usage?.output ?? 0) }),
      { input: 0, output: 0 },
    );
  const paid = model.requests.reduce(
    (sum, request) => ({ input: sum.input + request.paidInput, output: sum.output + request.paidOutput }),
    { input: 0, output: 0 },
  );
  const copies = readLines(join(folder, 'copies'));
  const missing = entries.filter((entry) => !copied.has(entry.id)).length;
  const settled: { status?: string; reason?: string } = input.settled.startsWith('{') ? JSON.parse(input.settled) : {};
  const expected = { lookup_a: 1, lookup_b: 1, lookup_c: 1, write_note: 1 };
  const extraRuns = Object.entries(expected)
    .filter(([name, count]) => countRuns(name) > count)
    .map(([name]) => name);
  const repeats = [...extraRuns, ...(repeated.length > 0 ? [`${repeated.length} model request`] : [])];
  let outcome = input.settled;

  if (settled.status === 'done') {
    outcome = repeats.length === 0 ? 'resumed, nothing repeated' : `resumed, repeated ${repeats.join(', ')}`;
  } else if (settled.status !== undefined) {
    outcome = `failed ${settled.status}${settled.reason === undefined ? '' : ` ${settled.reason}`}`;
  }

  return {
    point: input.point,
    killed: input.target,
    toolRuns: ['lookup_a', 'lookup_b', 'lookup_c', 'write_note'].map(countRuns).join('/'),
    modelRequests: model.requests.length,
    requestsRepeated: repeated.length,
    repeatedTokens: `${repeated.reduce((sum, request) => sum + request.paidInput, 0)}/${repeated.reduce((sum, request) => sum + request.paidOutput, 0)}`,
    promptStartsWithPrior: comparePrompts(model.requests),
    requestKinds: model.requests.map((request) => (request.kind === 'full' ? 'F' : 'C')).join(' '),
    clientSaw: String(input.atKill.at(-1)?.['clientSaw'] ?? '').slice(0, 160),
    logHolds: `${entries.map((entry) => `${describeEntry(entry)}${copied.has(entry.id) ? '' : '[not in log]'}`).join(' ')}; ${missing} missing, ${copies.filter((line) => line.endsWith('differs')).length} differ`,
    usage: `recorded ${recorded.input}/${recorded.output}, paid ${paid.input}/${paid.output}: ${recorded.input === paid.input && recorded.output === paid.output ? 'yes' : 'no'}`,
    outcome,
    detail: {
      settled: input.settled,
      guestStarts: input.guestStarts,
      atKill: input.atKill,
      commits: readLines(join(folder, 'commits')),
      hooks: readLines(join(folder, 'hooks')),
      toolRuns,
      clientSaw: readLines(join(folder, 'client-saw')).map((line) => line.slice(0, 200)),
      copies,
      guestErrors: input.guestErrors,
      requests: model.requests.map((request) => ({
        call: request.call,
        kind: request.kind,
        finished: request.finished,
        paidInput: request.paidInput,
        paidOutput: request.paidOutput,
        headers: request.headers,
        body: request.body,
      })),
      entries: entries.map((entry) => ({ id: entry.id, kind: entry.kind, model: entry.model })),
    },
  };
}
