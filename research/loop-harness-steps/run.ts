import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildPNG } from './build-png.ts';
import { readRecords } from './read-records.ts';
import type { HostOptions } from './run-host.ts';
import { type CapturedRequest, type ScriptPlan, startScriptedModel } from './start-scripted-model.ts';
import type { LogRecord, ModelCallUsage } from './types.ts';

// Drives every scripted row: it serves the scripted model and the tools' side effects, starts the
// host, starts it again after each kill of the host, and reads the requests, the client's events
// and the records to fill one row of the table. No row here calls a live model.
interface RowPlan {
  readonly name: string;
  readonly script?: ScriptPlan;
  readonly kill?: HostOptions['kill'];
  readonly host?: Partial<HostOptions>;
  // the turns of the row, each with the seeds of the images its message holds
  readonly turns?: { key: string; text: string; images?: number[] }[];
}

const runsFolder = join(import.meta.dir, 'runs');
mkdirSync(runsFolder, { recursive: true });
const model = startScriptedModel();

async function runRow(plan: RowPlan): Promise<Record<string, unknown>> {
  const folder = mkdtempSync(join(tmpdir(), 'loop-steps-'));
  const clientFile = join(folder, 'client.jsonl');
  writeFileSync(clientFile, '');
  model.reset(plan.script ?? {});
  const isStreamKill = plan.kill?.point === 'K2';
  let killsLeft = plan.kill?.times ?? 0;
  let hostStarts = 0;
  let outcome = 'stuck';
  let host: Bun.Subprocess<'ignore', 'pipe', 'inherit'> | null = null;

  // A kill in the middle of a stream is the driver's: the scripted model says when a request has
  // streamed 3 pieces and stalled, and the driver kills the guest or the host in that state.
  model.onStall = () => {
    if (!isStreamKill || killsLeft === 0 || plan.kill === undefined) {
      return;
    }

    killsLeft -= 1;
    appendFileSync(clientFile, `${JSON.stringify({ type: 'kill', point: 'K2', target: plan.kill.target })}\n`);

    if (plan.kill.target === 'H') {
      host?.kill('SIGKILL');
    } else {
      const guests = readEvents(clientFile).filter((event) => event.type === 'guest');
      process.kill(guests.at(-1)?.pid as number, 'SIGKILL');
    }
  };

  const turns = plan.turns ?? [{ key: 'turn-1', text: 'When is high tide?' }];
  let turn = 0;

  while (hostStarts < 14) {
    hostStarts += 1;
    const user = turns[turn] ?? { key: 'turn-1', text: '' };
    const kill = plan.kill === undefined || isStreamKill ? undefined : hostStarts === 1 || plan.kill.target === 'H' ? plan.kill : undefined;
    const hostKillsDone = readEvents(clientFile).filter((event) => event.type === 'kill').length;
    const options: HostOptions = {
      folder,
      effectURL: model.url,
      clientFile,
      profile: {
        harness: 'loop',
        api: 'anthropic-messages',
        model: 'claude-haiku-5-5',
        baseURL: model.url,
        effort: 'low',
        cacheLifetime: 'short',
        credential: { kind: 'api_key' },
      },
      user: {
        key: user.key,
        text: user.text,
        ...(user.images === undefined ? {} : { images: user.images.map((seed) => buildPNG(seed, 32)) }),
      },
      retryDelayMs: 300,
      ...plan.host,
      ...(kill === undefined || hostKillsDone >= kill.times ? {} : { kill: { ...kill, times: plan.kill?.target === 'H' ? 1 : kill.times } }),
    };
    const killsBefore = readEvents(clientFile).filter((event) => event.type === 'kill').length;
    host = Bun.spawn(['bun', join(import.meta.dir, 'run-host.ts')], {
      env: { ...process.env, HOST_OPTIONS: JSON.stringify(options) },
      stdout: 'pipe',
      stderr: 'inherit',
    });
    const running = host;
    let isTimedOut = false;
    const timer = setTimeout(() => {
      isTimedOut = true;
      running.kill('SIGKILL');
    }, 30_000);
    const output = await new Response(running.stdout).text();
    await running.exited;
    clearTimeout(timer);

    // A host that the watchdog stopped, or that died with no kill of this row logged, fails the
    // row. Only a kill that the row asked for, at the state it names, starts the host again.
    if (isTimedOut) {
      outcome = 'failed: the watchdog stopped a host that ran 30 s';
      break;
    }

    if (running.signalCode === 'SIGKILL') {
      const killsNow = readEvents(clientFile).filter((event) => event.type === 'kill').length;

      if (plan.kill?.target !== 'H' || killsNow === killsBefore) {
        outcome = 'failed: the host died with no kill of this row';
        break;
      }

      continue;
    }

    const last = output.trim().split('\n').at(-1) ?? '';
    outcome = last.startsWith('{') ? (JSON.parse(last) as { outcome: string }).outcome : `stuck (exit ${running.exitCode})`;
    turn += 1;

    if (outcome !== 'done' || turn >= turns.length) {
      break;
    }
  }

  // A row that asked for a kill and logged none measured no kill, so it fails.
  if (plan.kill !== undefined && !readEvents(clientFile).some((event) => event.type === 'kill')) {
    outcome = 'failed: the row ended with no kill';
  }

  const result = buildRowResult(plan, folder, clientFile, outcome, hostStarts);
  writeFileSync(
    join(runsFolder, `${plan.name}.json`),
    JSON.stringify({ ...result, requests: model.requests, ...readRecords(folder), events: readEvents(clientFile) }, null, 2),
  );
  rmSync(folder, { recursive: true, force: true });

  return result;
}

interface ClientEvent {
  type: string;
  text?: string;
  message?: number;
  pid?: number;
  tool?: string;
  as?: string;
  reason?: string;
}

function readEvents(clientFile: string): ClientEvent[] {
  return readFileSync(clientFile, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as ClientEvent);
}

function stripCacheMarks(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value, (key, inner: unknown) => (key === 'cache_control' ? undefined : inner)));
}

// Whether each request's effective prompt starts with the one before it: the same system prompt,
// the same tools, and the earlier messages as the first messages of the later request.
function checkPrefixes(requests: readonly CapturedRequest[]): string {
  for (const [index, request] of requests.entries()) {
    const prior = requests[index - 1];

    if (prior === undefined) {
      continue;
    }

    const now = stripCacheMarks(request.body) as CapturedRequest['body'];
    const before = stripCacheMarks(prior.body) as CapturedRequest['body'];
    // The provider package ends each request with an empty system message that carries the effort.
    // It holds no content and moves to the end of each request, so the check leaves it out.
    const isControl = (message: unknown) => JSON.stringify(message).startsWith('{"role":"system","content":[]');
    now.messages = (now.messages ?? []).filter((message) => !isControl(message));
    const priorMessages = (before.messages ?? []).filter((message) => !isControl(message));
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

function buildRowResult(plan: RowPlan, folder: string, clientFile: string, outcome: string, hostStarts: number): Record<string, unknown> {
  const { records, actions } = readRecords(folder);
  const requests = model.requests;
  const events = readEvents(clientFile);
  const count = (kind: string) => records.filter((record) => record.kind === kind).length;
  const answered = count('model.message');
  // An unused request is one the model was sent whose answer never reached the log. The log cannot
  // say which request that is, because a started request may never have left the host. A request
  // whose body the next request sends again is one, and so is a last request with no answer.
  const resent = requests.filter((request, index) => requests[index + 1]?.bodySha256 === request.bodySha256);
  const unused = requests.length - answered > resent.length ? [...resent, ...requests.slice(-1)] : resent;
  // A repeated request is a send of a body that an earlier request already sent.
  const repeated = requests.length - new Set(requests.map((request) => request.bodySha256)).size;
  const usageOf = (record: LogRecord) => {
    const usage = record.payload.usage as ModelCallUsage | undefined;

    return usage === undefined || (record.kind !== 'model.message' && record.kind !== 'model.request_ended')
      ? { input: 0, output: 0 }
      : { input: usage.input + usage.cacheRead + usage.cacheWrite, output: usage.output };
  };
  const recorded = records.reduce(
    (sum, record) => ({ input: sum.input + usageOf(record).input, output: sum.output + usageOf(record).output }),
    { input: 0, output: 0 },
  );
  const paid = requests.reduce(
    (sum, request) => ({ input: sum.input + request.inputTokens, output: sum.output + request.outputTokens }),
    { input: 0, output: 0 },
  );
  const estimates = records.filter((record) => record.payload.isEstimated === true).length;
  const messages = events.filter((event) => event.type === 'message').map((event) => event.message);
  // The client got a reply twice when 2 of its messages name one reply record. Equal text in 2
  // turns is 2 replies.
  const deliveredTwice = new Set(messages.filter((message, index) => messages.indexOf(message) !== index)).size;
  const runs = model.toolRuns;
  const names = ['lookup_a', 'lookup_b', 'lookup_c', 'write_note'];
  const settled = events.filter((event) => event.type === 'call_settled').map((event) => `${event.tool} as ${event.as}`);
  const again = requests.filter((request) => request.stage.endsWith('-again')).length;
  const parts = [
    ...(repeated > 0 ? [`${repeated} model request${repeated > 1 ? 's' : ''}`] : []),
    ...names.filter((name) => (runs[name] ?? 0) > 1),
  ];
  let finalOutcome = outcome;

  if (outcome === 'done') {
    finalOutcome = parts.length === 0 ? 'resumed, nothing repeated' : `resumed, repeated ${parts.join(', ')}`;

    if (settled.length > 0) {
      finalOutcome += `; settled ${settled.join(', ')}`;
    }

    if (again > 0) {
      finalOutcome += `; the model asked again in ${again} more request${again > 1 ? 's' : ''}`;
    }
  }

  const kinds = [
    'model.request_started',
    'model.request_ended',
    'model.message',
    'tool_called',
    'tool_result',
    'task.step_committed',
    'task.step_interrupted',
    'task.step_errored',
    'task.held',
    'task.failed',
  ];

  return {
    point: plan.name,
    killed:
      plan.kill === undefined
        ? 'nothing'
        : `${plan.kill.target === 'G' ? 'guest' : 'host'} x${events.filter((event) => event.type === 'kill').length}`,
    toolRuns: names.map((name) => runs[name] ?? 0).join('/'),
    requestsSent: requests.length,
    requestsRepeated: repeated,
    repeatedTokens: `${unused.reduce((sum, request) => sum + request.inputTokens, 0)}/${unused.reduce((sum, request) => sum + request.outputTokens, 0)}`,
    startsWithPrior: checkPrefixes(requests),
    requestKind: [...new Set(requests.map((request) => (request.body.system !== undefined && request.body.tools !== undefined ? 'full' : 'continuation')))].join(', '),
    clientSaw: `no partial; ${messages.length} message${messages.length === 1 ? '' : 's'}${deliveredTwice > 0 ? `, ${deliveredTwice} twice` : ''}`,
    logHolds: kinds
      .filter((kind) => count(kind) > 0)
      .map((kind) => `${kind.replace('model.', '').replace('task.', '')} ${count(kind)}`)
      .join(', '),
    usageMatches: `recorded ${recorded.input}/${recorded.output}, paid ${paid.input}/${paid.output}: ${recorded.input === paid.input && recorded.output === paid.output ? 'yes' : 'no'}${estimates > 0 ? ` (${estimates} estimated)` : ''}`,
    outcome: finalOutcome,
    hostStarts,
    checks: {
      answered,
      actions: actions.map((action) => `${action.tool} ${action.status} from ${action.stepKey}`),
      stages: requests.map((request) => request.stage),
      images: requests.map((request) => {
        const text = JSON.stringify(request.body.messages ?? []);

        return `${text.split('"type":"image"').length - 1} images, markers ${[...text.matchAll(/dropped-image id=\\"([^"\\]+)\\" n=\\"(\d+)/g)].map((match) => `${match[2]}:${match[1]}`).join(' ') || 'none'}`;
      }),
      bodyHashes: requests.map((request) => request.bodySha256.slice(0, 12)),
      stepErrors: records.filter((record) => record.kind === 'task.step_errored').map((record) => record.payload.reason),
      requestEnds: records
        .filter((record) => record.kind === 'model.request_ended')
        .map((record) => `${record.payload.outcome as string}${record.payload.error === undefined ? '' : `:${record.payload.error as string}`}`),
    },
  };
}

const lookups = ['lookup_a', 'lookup_b', 'lookup_c'];
const stalls = [1, 2, 3, 4, 5, 6, 7, 8];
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
  { name: 'K6-G', script: { holdTools: lookups }, kill: { point: 'K6', target: 'G', times: 1 } },
  { name: 'K6-H', script: { holdTools: lookups }, kill: { point: 'K6', target: 'H', times: 1 } },
  { name: 'K7-G', kill: { point: 'K7', target: 'G', times: 1 } },
  { name: 'K7-H', kill: { point: 'K7', target: 'H', times: 1 } },
  { name: 'K8-G', script: { holdTools: ['lookup_b', 'lookup_c'] }, kill: { point: 'K8', target: 'G', times: 1 } },
  { name: 'K8-H', script: { holdTools: ['lookup_b', 'lookup_c'] }, kill: { point: 'K8', target: 'H', times: 1 } },
  { name: 'K9-G', kill: { point: 'K9', target: 'G', times: 1 } },
  { name: 'K9-H', kill: { point: 'K9', target: 'H', times: 1 } },
  { name: 'K9b-G', kill: { point: 'K9b', target: 'G', times: 1 } },
  { name: 'K9b-H', kill: { point: 'K9b', target: 'H', times: 1 } },
  {
    name: 'K10-H',
    script: { failures: [{ ordinal: 1, status: 529, type: 'overloaded_error', message: 'Overloaded' }] },
    kill: { point: 'K10', target: 'H', times: 1 },
    host: { retryDelayMs: 1500 },
  },
  { name: 'K11-G', script: { stallOrdinals: stalls }, kill: { point: 'K2', target: 'G', times: 6 } },
  { name: 'K11-H', script: { stallOrdinals: stalls }, kill: { point: 'K2', target: 'H', times: 6 } },
  // a queued call killed between its intent and its action
  { name: 'Q9a-H', kill: { point: 'Q9a', target: 'H', times: 1 } },
  // the lookups finish, the host dies before a result is stored, and the model then calls lookup_b
  // again with equal input: once with the duplicate check over the turn's steps, once over one step
  { name: 'Q9-turn', script: { repeatsLookupB: true }, kill: { point: 'K7', target: 'H', times: 1 } },
  { name: 'Q9-step', script: { repeatsLookupB: true }, kill: { point: 'K7', target: 'H', times: 1 }, host: { repeatScope: 'step' } },
  // one message with 3 images, on a profile whose limit is 2 images in one request
  {
    name: 'IMG-OVER',
    host: { imageLimit: { count: 2, bytes: 1_000_000 } },
    turns: [{ key: 'turn-1', text: 'Here are 3 charts.', images: [1, 2, 3] }],
  },
  // 3 turns with images, on a profile whose limit is 4 images in one request
  {
    name: 'IMG',
    host: { imageLimit: { count: 4, bytes: 1_000_000 } },
    turns: [
      { key: 'turn-1', text: 'When is high tide?', images: [1, 2, 3] },
      { key: 'turn-2', text: 'And here are 3 more charts.', images: [4, 5, 6] },
      { key: 'turn-3', text: 'And 2 more.', images: [7, 8] },
    ],
  },
];

const wanted = process.argv.slice(2);
const columns = [
  'point',
  'killed',
  'toolRuns',
  'requestsSent',
  'requestsRepeated',
  'repeatedTokens',
  'startsWithPrior',
  'requestKind',
  'clientSaw',
  'logHolds',
  'usageMatches',
  'outcome',
];

for (const row of rows.filter((entry) => wanted.length === 0 || wanted.includes(entry.name))) {
  const result = await runRow(row);
  console.log(`| ${columns.map((column) => String(result[column])).join(' | ')} |`);
  console.log(`  ${JSON.stringify(result.checks)}`);
}

await model.stop();
process.exit(0);
