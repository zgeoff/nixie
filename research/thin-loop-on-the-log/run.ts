import { Database } from 'bun:sqlite';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LogRecord } from './log-store.ts';
import type { HostOptions } from './run-host.ts';
import { type CapturedRequest, type ScriptPlan, startScriptedModel } from './start-scripted-model.ts';

// Drives every scripted row: it serves the scripted model and the tools' side effects, starts the
// host, starts it again after each kill of the host, and reads the requests, the client's events
// and the records to fill one row of the table. No row here calls a live model.
interface RowPlan {
  readonly name: string;
  readonly script?: ScriptPlan;
  readonly kill?: HostOptions['kill'];
  readonly host?: Partial<HostOptions>;
  readonly mode?: 'turn' | 'step';
  readonly loop?: 'own';
  // a second turn on the same log, with its own script, after the first turn ends
  readonly followUp?: { script: ScriptPlan; text: string };
}

export interface RowResult {
  readonly point: string;
  readonly killed: string;
  readonly toolRuns: string;
  readonly requestsSent: number;
  readonly requestsRepeated: number;
  readonly repeatedTokens: string;
  readonly startsWithPrior: string;
  readonly requestKind: string;
  readonly clientSaw: string;
  readonly logHolds: string;
  readonly usageMatches: string;
  readonly outcome: string;
  readonly hostStarts: number;
  readonly checks: Record<string, unknown>;
}

const runsFolder = join(import.meta.dir, 'runs');
mkdirSync(runsFolder, { recursive: true });
const model = startScriptedModel();

export async function runRow(plan: RowPlan): Promise<RowResult> {
  const folder = mkdtempSync(join(tmpdir(), 'thin-loop-'));
  const clientFile = join(folder, 'client.jsonl');
  writeFileSync(clientFile, '');
  model.reset(plan.script ?? {});
  let hostStarts = 0;
  let hostKillsLeft = plan.kill?.target === 'H' ? plan.kill.times : 0;
  let outcome = 'stuck';
  let hostCounts: object = {};

  async function runHost(user: { key: string; text: string }): Promise<void> {
    while (hostStarts < 12) {
      hostStarts += 1;
      const kill =
        plan.kill === undefined
          ? undefined
          : plan.kill.target === 'G'
            ? hostStarts === 1
              ? plan.kill
              : undefined
            : hostKillsLeft > 0
              ? { ...plan.kill, times: 1 }
              : undefined;
      const options: HostOptions = {
        folder,
        effectURL: model.url,
        clientFile,
        guest: { provider: 'anthropic', modelID: 'claude-haiku-5-5', baseURL: model.url, mode: plan.mode ?? 'turn',
          ...(plan.loop === undefined ? {} : { loop: plan.loop }),
        },
        user,
        retryDelayMs: 1500,
        ...plan.host,
        ...(kill === undefined ? {} : { kill }),
      };
      const host = Bun.spawn(['bun', join(import.meta.dir, 'run-host.ts')], {
        env: { ...process.env, HOST_OPTIONS: JSON.stringify(options) },
        stdout: 'pipe',
        stderr: 'inherit',
      });
      const timer = setTimeout(() => host.kill('SIGKILL'), 30_000);
      const output = await new Response(host.stdout).text();
      await host.exited;
      clearTimeout(timer);

      if (host.signalCode === 'SIGKILL' && hostKillsLeft > 0) {
        hostKillsLeft -= 1;
        continue;
      }

      const last = output.trim().split('\n').at(-1) ?? '';
      const parsed = last.startsWith('{') ? (JSON.parse(last) as { outcome: string }) : null;
      outcome = parsed?.outcome ?? `stuck (${host.signalCode})`;
      hostCounts = parsed ?? {};
      break;
    }
  }

  await runHost({ key: 'turn-1', text: 'When is high tide?' });

  if (plan.followUp !== undefined) {
    model.plan = plan.followUp.script;
    await runHost({ key: 'turn-2', text: plan.followUp.text });
  }

  const result = buildRowResult(plan, folder, clientFile, outcome, hostStarts, hostCounts);
  writeFileSync(
    join(runsFolder, `${plan.name}.json`),
    JSON.stringify({ ...result, requests: model.requests, records: readRecords(folder) }, null, 2),
  );
  rmSync(folder, { recursive: true, force: true });

  return result;
}

export function readRecords(folder: string): LogRecord[] {
  const path = join(folder, 'nixie.db');

  if (!existsSync(path)) {
    return [];
  }

  const db = new Database(path, { readonly: true });
  const rows = db.query('SELECT * FROM spike_log ORDER BY seq').all() as {
    seq: number;
    kind: string;
    key: string | null;
    body: string;
    at_ms: number;
  }[];
  db.close();

  return rows.map((row) => ({
    seq: row.seq,
    kind: row.kind,
    key: row.key,
    body: JSON.parse(row.body),
    atMs: row.at_ms,
  }));
}

function stripCacheMarks(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, (key, inner: unknown) => (key === 'cache_control' ? undefined : inner)));
}

// Whether each request's effective prompt starts with the one before it: the same system prompt,
// the same tools, and the earlier messages as the first messages of the later request.
export function checkPrefixes(requests: readonly CapturedRequest[]): string {
  for (const [index, request] of requests.entries()) {
    const prior = requests[index - 1];

    if (prior === undefined) {
      continue;
    }

    const now = stripCacheMarks(request.body) as CapturedRequest['body'];
    const before = stripCacheMarks(prior.body) as CapturedRequest['body'];
    const priorMessages = before.messages ?? [];
    const isSame =
      JSON.stringify(now.system) === JSON.stringify(before.system) &&
      JSON.stringify(now.tools) === JSON.stringify(before.tools) &&
      JSON.stringify((now.messages ?? []).slice(0, priorMessages.length)) === JSON.stringify(priorMessages);

    if (!isSame) {
      return `no (request ${request.ordinal})`;
    }
  }

  return requests.length > 1 ? 'yes' : 'n-a';
}

function checkToolPairs(requests: readonly CapturedRequest[]): { unanswered: number; fillerTexts: number } {
  let unanswered = 0;
  let fillerTexts = 0;

  for (const request of requests) {
    const text = JSON.stringify(request.body.messages ?? []);
    fillerTexts += text.includes('No result provided') ? 1 : 0;
    const uses = [...text.matchAll(/"type":"tool_use","id":"([^"]+)"/g)].map((match) => match[1]);
    const results = new Set([...text.matchAll(/"tool_use_id":"([^"]+)"/g)].map((match) => match[1]));
    unanswered += uses.filter((id) => !results.has(id as string)).length;
  }

  return { unanswered, fillerTexts };
}

function buildRowResult(
  plan: RowPlan,
  folder: string,
  clientFile: string,
  outcome: string,
  hostStarts: number,
  hostCounts: object,
): RowResult {
  const records = readRecords(folder);
  const requests = model.requests;
  const seen = new Set<string>();
  const repeats = requests.filter((request) => {
    const isRepeat = seen.has(request.stage);
    seen.add(request.stage);

    return isRepeat;
  });
  const events = readFileSync(clientFile, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as { type: string; text?: string; reason?: string; name?: string });
  let pendingChars = 0;
  const resets: string[] = [];

  for (const event of events) {
    if (event.type === 'delta') {
      pendingChars += event.text?.length ?? 0;
    } else if (event.type === 'answer_reset') {
      resets.push(`${pendingChars} chars then a reset (${event.reason})`);
      pendingChars = 0;
    } else if (event.type === 'message') {
      pendingChars = 0;
    }
  }

  const messages = events.filter((event) => event.type === 'message').map((event) => event.text);
  const duplicates = messages.length - new Set(messages).size;
  const count = (kind: string) => records.filter((record) => record.kind === kind).length;
  const usageOf = (record: LogRecord) => {
    const usage = (record.body as { usage?: { input: number; output: number; cacheRead: number; cacheWrite: number } })
      .usage;

    return usage === undefined ? 0 : usage.input + usage.output + usage.cacheRead + usage.cacheWrite;
  };
  const recorded = records.reduce((sum, record) => sum + usageOf(record), 0);
  const paid = requests.reduce((sum, request) => sum + request.inputTokens + request.outputTokens, 0);
  const withUsage = records.filter((record) => usageOf(record) > 0).length;
  const unrecordedCount = Math.max(0, requests.length - withUsage);
  const commits = records.filter((record) => record.kind === 'step_commit');
  const outcomes = records.filter((record) => record.kind === 'tool_outcome');
  const commitsAgree = commits.every((commit) => {
    const body = commit.body as { assistantSeq: number; cursor: number };

    return outcomes
      .filter((record) => record.key?.startsWith(`${body.assistantSeq}:`) === true)
      .every((record) => record.seq <= body.cursor && record.seq < commit.seq);
  });
  const runs = model.toolRuns;
  const repeatedTools =
    plan.script?.scenario === 'chain'
      ? []
      : ['lookup_a', 'lookup_b', 'lookup_c', 'write_note'].filter((name) => (runs[name] ?? 0) > 1);
  const interrupted = events.filter((event) => event.type === 'tool_interrupted').map((event) => event.name);
  const repeatedParts = [
    ...(repeats.length > 0 ? [`${repeats.length} model request${repeats.length > 1 ? 's' : ''}`] : []),
    ...repeatedTools,
  ];
  let finalOutcome = outcome;

  if (outcome === 'done') {
    finalOutcome = repeatedParts.length === 0 ? 'resumed, nothing repeated' : `resumed, repeated ${repeatedParts.join(', ')}`;

    if (interrupted.length > 0) {
      finalOutcome += `; ${interrupted.join(', ')} reported interrupted`;
    }
  }

  return {
    point: plan.name,
    killed: plan.kill === undefined ? 'nothing' : `${plan.kill.target === 'G' ? 'guest' : 'host'} x${plan.kill.times}`,
    toolRuns: ['lookup_a', 'lookup_b', 'lookup_c', 'write_note'].map((name) => runs[name] ?? 0).join('/'),
    requestsSent: requests.length,
    requestsRepeated: repeats.length,
    repeatedTokens: `${repeats.reduce((sum, request) => sum + request.inputTokens, 0)}/${repeats.reduce((sum, request) => sum + request.outputTokens, 0)}`,
    startsWithPrior: checkPrefixes(requests),
    requestKind: requests.every((request) => request.body.system !== undefined && request.body.tools !== undefined)
      ? 'full'
      : 'mixed',
    clientSaw: `${resets.length === 0 ? 'no partial lost' : resets.join('; ')}; ${messages.length} message${messages.length === 1 ? '' : 's'}${duplicates > 0 ? `, ${duplicates} twice` : ''}`,
    logHolds:
      [
        'request_started',
        'request_interrupted',
        'request_failed',
        'request_aborted',
        'assistant',
        'tool_intent',
        'tool_outcome',
        'step_commit',
        'turn_failed',
      ]
        .filter((kind) => count(kind) > 0)
        .map((kind) => `${kind} ${count(kind)}`)
        .join(', ') + '; no partial',
    usageMatches:
      recorded === paid
        ? 'yes'
        : `no: ${paid - recorded} tokens paid and not recorded, ${unrecordedCount} request${unrecordedCount === 1 ? '' : 's'} with no usage record`,
    outcome: finalOutcome,
    hostStarts,
    checks: {
      ...checkToolPairs(requests),
      hostCounts,
      requestGapsMs: requests.slice(1).map((request, index) => request.atMs - (requests[index]?.atMs ?? 0)),
      commitsAgree, stepKeys: commits.map((commit) => commit.key), recorded, paid },
  };
}

const rows: RowPlan[] = [
  { name: 'K0' },
  { name: 'K1-G', kill: { point: 'K1', target: 'G', times: 1 } },
  { name: 'K1-H', kill: { point: 'K1', target: 'H', times: 1 } },
  { name: 'K2-G', script: { stallOrdinals: [1] }, kill: { point: 'K2', target: 'G', times: 1 } },
  { name: 'K2-H', script: { stallOrdinals: [1] }, kill: { point: 'K2', target: 'H', times: 1 } },
  { name: 'K4-G', kill: { point: 'K4', target: 'G', times: 1 } },
  { name: 'K4-H', kill: { point: 'K4', target: 'H', times: 1 } },
  { name: 'K5-G', kill: { point: 'K5', target: 'G', times: 1 } },
  { name: 'K5-H', kill: { point: 'K5', target: 'H', times: 1 } },
  { name: 'K6-G', script: { toolMs: 500 }, kill: { point: 'K6', target: 'G', times: 1 } },
  { name: 'K6-H', script: { toolMs: 500 }, kill: { point: 'K6', target: 'H', times: 1 } },
  { name: 'K7-G', kill: { point: 'K7', target: 'G', times: 1 } },
  { name: 'K7-H', kill: { point: 'K7', target: 'H', times: 1 } },
  { name: 'K8-G', kill: { point: 'K8', target: 'G', times: 1 } },
  { name: 'K8-H', kill: { point: 'K8', target: 'H', times: 1 } },
  { name: 'K9-G', kill: { point: 'K9', target: 'G', times: 1, step: 1 } },
  { name: 'K9-H', kill: { point: 'K9', target: 'H', times: 1, step: 1 } },
  {
    name: 'K10-H',
    script: { failures: [{ ordinal: 1, status: 529, type: 'overloaded_error', message: 'Overloaded' }] },
    kill: { point: 'K10', target: 'H', times: 1 },
  },
  {
    name: 'K11-G',
    script: { stallOrdinals: [1, 2, 3, 4, 5, 6, 7] },
    kill: { point: 'K2', target: 'G', times: 6 },
  },
  {
    name: 'K11-H',
    script: { stallOrdinals: [1, 2, 3, 4, 5, 6, 7] },
    kill: { point: 'K2', target: 'H', times: 6 },
  },
  { name: 'B1-step1-G', kill: { point: 'B1', target: 'G', times: 1, step: 1 } },
  { name: 'B1-step1-H', kill: { point: 'B1', target: 'H', times: 1, step: 1 } },
  { name: 'B1-final-H', kill: { point: 'B1', target: 'H', times: 1, step: 3 } },
  { name: 'K9-final-H', kill: { point: 'K9', target: 'H', times: 1, step: 3 } },
  { name: 'step-mode', mode: 'step' },
  { name: 'step-mode-K8-H', mode: 'step', kill: { point: 'K8', target: 'H', times: 1 } },
  { name: 'chain-10', script: { scenario: 'chain' } },
  { name: 'steer', script: { stallOrdinals: [1], stallMs: 300 }, host: { inject: { kind: 'steer', text: 'Also say the low tide.' } } },
  {
    name: 'interrupt',
    script: { stallOrdinals: [1] },
    host: { inject: { kind: 'interrupt', text: 'Stop. When is low tide?' } },
  },
  {
    name: 'overflow-once',
    followUp: {
      text: 'And tomorrow?',
      script: {
        failures: [
          { ordinal: 4, status: 400, type: 'invalid_request_error', message: 'prompt is too long: 213462 tokens > 200000 maximum' },
        ],
      },
    },
  },
  {
    name: 'overflow-twice',
    followUp: {
      text: 'And tomorrow?',
      script: {
        failures: [4, 6].map((ordinal) => ({
          ordinal,
          status: 400,
          type: 'invalid_request_error',
          message: 'prompt is too long: 213462 tokens > 200000 maximum',
        })),
      },
    },
  },
  { name: 'own-K0', loop: 'own' },
  { name: 'own-step-mode', loop: 'own', mode: 'step' },
  { name: 'own-K2-G', loop: 'own', script: { stallOrdinals: [1] }, kill: { point: 'K2', target: 'G', times: 1 } },
  { name: 'own-K4-G', loop: 'own', kill: { point: 'K4', target: 'G', times: 1 } },
  { name: 'own-K8-H', loop: 'own', kill: { point: 'K8', target: 'H', times: 1 } },
  { name: 'own-K9-H', loop: 'own', kill: { point: 'K9', target: 'H', times: 1, step: 1 } },
  {
    name: 'own-interrupt',
    loop: 'own',
    script: { stallOrdinals: [1] },
    host: { inject: { kind: 'interrupt', text: 'Stop. When is low tide?' } },
  },
  { name: 'second-turn', followUp: { text: 'And tomorrow?', script: {} } },
];

if (import.meta.main) {
  const only = process.argv.slice(2);
  const results: RowResult[] = [];

  for (const plan of rows.filter((row) => only.length === 0 || only.includes(row.name))) {
    const result = await runRow(plan);
    results.push(result);
    console.log(JSON.stringify(result));
  }

  const header =
    '| point | killed | tool runs (a/b/c/note) | model requests sent | requests repeated | repeated tokens in/out | effective prompt starts with the prior one | request kind | client saw | log holds | usage recorded = usage paid | outcome |';
  const lines = results.map(
    (row) =>
      `| ${row.point} | ${row.killed} | ${row.toolRuns} | ${row.requestsSent} | ${row.requestsRepeated} | ${row.repeatedTokens} | ${row.startsWithPrior} | ${row.requestKind} | ${row.clientSaw} | ${row.logHolds} | ${row.usageMatches} | ${row.outcome} |`,
  );
  writeFileSync(join(runsFolder, 'table.md'), [header, `|${' --- |'.repeat(12)}`, ...lines].join('\n'));
  await model.stop();
  process.exit(0);
}
