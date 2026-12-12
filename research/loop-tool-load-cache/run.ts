import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AnswerMessage, LoopTurnProfile, ModelAnswer } from '../../libs/wire/src/entries/loop/index.ts';
import type { StoredRecord, ToolShapes } from './build-input.ts';
import { buildInput, collectToolShapes } from './build-input.ts';
import { buildOpening, loadedToolName, searchToolName } from './build-opening.ts';
import { writeToolShapes } from './write-tool-shapes.ts';

// Runs the measurement on one route: a control of 2 requests with no load, then the 3 requests of
// a load. Each request comes from a new guest process, which gets an input built again from the
// records stored on disk. A local stand-in for the credential broker sits between the guest and the
// API: it puts the real credential on each request, writes the design's tool shapes into the body,
// and counts each request it sends. With --dry it sends nothing and answers each request with an
// error, and the host makes up the model's answers, so every payload can be read for free.
type RouteName = 'openai-key' | 'claude-plan' | 'chatgpt-plan';

interface Route {
  readonly profile: Omit<LoopTurnProfile, 'baseURL'>;
  readonly provider: string;
  readonly upstream: () => string;
  readonly isStandIn: (authorization: string) => boolean;
  readonly readCredential: () => string;
}

const environment = process.env;
const gatewayURL = environment.NIXIE_SPIKE_GATEWAY_URL ?? 'http://127.0.0.1:18081';
const routes: Record<RouteName, Route> = {
  'openai-key': {
    profile: { harness: 'loop', api: 'openai-responses', model: 'gpt-6-luna', effort: 'low', cacheLifetime: 'short', credential: { kind: 'api_key' } },
    provider: 'openai',
    upstream: () => 'https://api.openai.com/v1',
    isStandIn: (authorization) => authorization === 'Bearer nixie-broker-placeholder',
    readCredential: () => readSecret('NIXIE_SPIKE_OPENAI_KEY'),
  },
  'claude-plan': {
    profile: { harness: 'loop', api: 'anthropic-messages', model: 'claude-haiku-5-5', effort: 'low', cacheLifetime: 'short', credential: { kind: 'claude_plan' } },
    provider: 'anthropic',
    upstream: () => 'https://api.anthropic.com',
    isStandIn: (authorization) => authorization === 'Bearer sk-ant-oat-nixie-broker-placeholder',
    readCredential: () => readSecret('NIXIE_SPIKE_CLAUDE_PLAN_TOKEN'),
  },
  'chatgpt-plan': {
    profile: {
      harness: 'loop',
      api: 'openai-responses',
      model: 'gpt-6-luna',
      effort: 'low',
      cacheLifetime: 'short',
      credential: { kind: 'chatgpt_plan', accountID: 'spike-account', planType: 'plus' },
    },
    provider: 'openai-codex',
    upstream: () => `${gatewayURL}/${readSecret('NIXIE_SPIKE_GATEWAY_SANDBOX')}/gpt-6-luna`,
    isStandIn: (authorization) => authorization.startsWith('Bearer ') && authorization.endsWith('.nixie-broker-placeholder'),
    readCredential: () => readFileSync(readSecret('NIXIE_SPIKE_ROUTE_KEY_FILE'), 'utf8').trim(),
  },
};

function readSecret(name: string): string {
  const value = environment[name];

  if (value === undefined || value === '') {
    throw new Error(`set ${name} in the environment of this command`);
  }

  return value;
}

const requestLimit = 28;
const runsFolder = join(import.meta.dir, 'runs');
const counterFile = join(runsFolder, 'requests-sent.jsonl');
const args = process.argv.slice(2);
const isDry = args.includes('--dry');
// --first stops each sequence after its first request, to see which tool the model calls first.
const isFirstOnly = args.includes('--first');
const routeName = args.find((arg) => arg in routes);

if (routeName === undefined || !(routeName in routes)) {
  throw new Error(`name one route: ${Object.keys(routes).join(', ')}`);
}

const route = routes[routeName as RouteName];
mkdirSync(runsFolder, { recursive: true });

interface Payload {
  readonly sequence: string;
  readonly step: number;
  readonly headerNames: readonly string[];
  readonly anthropicBeta: string | null;
  readonly sentStandIn: boolean;
  readonly body: Record<string, unknown>;
}

interface Sent {
  readonly status: number;
  readonly error: string | null;
}

// What the host tells the broker before each guest process starts.
let current: { sequence: string; step: number; shapes: ToolShapes } | null = null;
const payloads: Payload[] = [];
const sends: Sent[] = [];
const brokerPath = `/${randomUUID()}`;

function countSent(): number {
  return existsSync(counterFile) ? readFileSync(counterFile, 'utf8').split('\n').filter((line) => line !== '').length : 0;
}

async function answerGuest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const authorization = request.headers.get('authorization') ?? '';

  if (!url.pathname.startsWith(`${brokerPath}/`) || current === null) {
    return new Response('refused', { status: 403 });
  }

  const step = current;
  const sentBody: unknown = JSON.parse(await request.text());

  if (typeof sentBody !== 'object' || sentBody === null || Array.isArray(sentBody)) {
    return new Response('refused: the body is not a JSON object', { status: 400 });
  }

  const body = writeToolShapes(route.profile.api, { ...sentBody }, step.shapes);
  payloads.push({
    sequence: step.sequence,
    step: step.step,
    headerNames: [...request.headers.keys()].sort(),
    anthropicBeta: request.headers.get('anthropic-beta'),
    sentStandIn: route.isStandIn(authorization),
    body,
  });

  if (!route.isStandIn(authorization)) {
    return new Response('refused: the guest sent no stand-in', { status: 403 });
  }

  if (isDry) {
    return Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'dry run, nothing sent' } }, { status: 400 });
  }

  if (countSent() >= requestLimit) {
    sends.push({ status: 0, error: `the spike's limit of ${requestLimit} requests is reached` });

    return Response.json({ type: 'error', error: { type: 'invalid_request_error', message: 'the spike request limit is reached' } }, { status: 400 });
  }

  appendFileSync(counterFile, `${JSON.stringify({ route: routeName, sequence: step.sequence, step: step.step, at: new Date().toISOString() })}\n`);

  const headers = new Headers(request.headers);
  headers.set('authorization', `Bearer ${route.readCredential()}`);
  headers.delete('host');
  headers.delete('content-length');
  headers.delete('accept-encoding');

  const upstream = await fetch(`${route.upstream()}${url.pathname.slice(brokerPath.length)}${url.search}`, {
    method: request.method,
    headers,
    body: JSON.stringify(body),
  });
  const answerHeaders = new Headers({ 'content-type': upstream.headers.get('content-type') ?? 'application/json' });

  if (upstream.status >= 400) {
    const text = await upstream.text();
    sends.push({ status: upstream.status, error: text.slice(0, 1_000) });

    return new Response(text, { status: upstream.status, headers: answerHeaders });
  }

  sends.push({ status: upstream.status, error: null });

  return new Response(upstream.body, { status: upstream.status, headers: answerHeaders });
}

const broker = Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 0, fetch: answerGuest });
const profile: LoopTurnProfile = { ...route.profile, baseURL: `${broker.url.origin}${brokerPath}` };
const guestEnvironment = Object.fromEntries(Object.entries(environment).filter(([name]) => !name.startsWith('NIXIE_SPIKE_')));
const stamp = environment.NIXIE_SPIKE_STAMP ?? Date.now().toString(36);
const runFolder = join(runsFolder, `${routeName}-${stamp}${isDry ? '-dry' : ''}`);
mkdirSync(runFolder, { recursive: true });

interface Row {
  readonly sequence: string;
  readonly step: number;
  readonly status: number | null;
  readonly answer: string;
  readonly stop: string | null;
  readonly calls: readonly string[];
  readonly text: string;
  readonly usage: unknown;
  readonly detail: string | null;
}

const rows: Row[] = [];

// Sends one step from a new guest process. The records go to disk first, and the input is built
// again from what the disk holds, as a new host process would build it.
async function sendStep(sequence: string, step: number, nonce: string, records: readonly StoredRecord[]): Promise<ModelAnswer> {
  const recordsFile = join(runFolder, `${sequence}-records.json`);
  writeFileSync(recordsFile, JSON.stringify(records, null, 2));
  const stored: StoredRecord[] = JSON.parse(readFileSync(recordsFile, 'utf8'));
  const opening = buildOpening(nonce);
  current = { sequence, step, shapes: collectToolShapes(opening, stored) };
  const sentBefore = sends.length;

  const guest = Bun.spawn(['bun', '--no-env-file', join(import.meta.dir, 'run-guest.ts')], {
    cwd: import.meta.dir,
    env: guestEnvironment,
    stdin: new TextEncoder().encode(JSON.stringify({ input: buildInput(opening, stored, `spike-${nonce}`), profile })),
    stdout: 'pipe',
    stderr: 'inherit',
  });
  const output = await new Response(guest.stdout).text();
  await guest.exited;
  current = null;

  const last = output.trim().split('\n').at(-1) ?? '';
  const answer: ModelAnswer = last.startsWith('{')
    ? JSON.parse(last)
    : { type: 'failed', error: 'guest', detail: `the guest wrote no answer and exited ${guest.exitCode}` };
  const sent = sends.slice(sentBefore).at(-1) ?? null;

  rows.push({
    sequence,
    step,
    status: sent?.status ?? null,
    answer: answer.type,
    stop: answer.type === 'answer' ? answer.stop : null,
    calls: answer.type === 'answer' ? answer.message.content.flatMap((block) => (block.type === 'call' ? [block.name] : [])) : [],
    text: answer.type === 'answer' ? answer.message.content.flatMap((block) => (block.type === 'text' ? [block.text.slice(0, 200)] : [])).join(' ') : '',
    usage: answer.usage ?? null,
    detail: answer.type === 'failed' ? `${answer.error}: ${answer.detail.slice(0, 600)}` : (sent?.error ?? null),
  });

  return isDry ? fabricateAnswer(step) : answer;
}

// With --dry, the answer the model would give: a search call after the opening, and a call of the
// loaded tool after the search's result.
function fabricateAnswer(step: number): ModelAnswer {
  const isResponses = route.profile.api === 'openai-responses';
  const id = isResponses ? `call_dry_${step}|fc_dry_${step}` : `toolu_dry_${step}`;
  const message: AnswerMessage = {
    role: 'assistant',
    content:
      step === 3
        ? [{ type: 'text', text: 'The next high tide is at 14:32.' }]
        : [{ type: 'call', id, name: step === 1 ? searchToolName : loadedToolName, input: step === 1 ? { query: 'tide table' } : { pier: 'Dunmore' } }],
    source: { provider: route.provider, api: route.profile.api, model: route.profile.model },
  };

  return { type: 'answer', message, stop: step === 3 ? 'end' : 'calls' };
}

function findCall(answer: ModelAnswer, name: string): number {
  if (answer.type !== 'answer') {
    return -1;
  }

  return answer.message.content.filter((block) => block.type === 'call').findIndex((block) => block.name === name);
}

// The control: the opening, then the result of the first call as plain text that loads nothing.
// Whichever tool the model called, the result is the same text. The control's second request
// replays a different first answer from the load's, so its size differs by more than the load.
async function runControl(nonce: string): Promise<void> {
  const first = await sendStep('control', 1, nonce, []);

  if (isFirstOnly || first.type !== 'answer' || !first.message.content.some((block) => block.type === 'call')) {
    return;
  }

  await sendStep('control', 2, nonce, [
    { kind: 'answer', message: first.message },
    { kind: 'result', call: 0, text: loadedToolName },
  ]);
}

// The load: the opening, the search's result that loads one tool, then that tool's result.
async function runLoad(nonce: string): Promise<void> {
  const first = await sendStep('load', 1, nonce, []);
  const searchCall = findCall(first, searchToolName);

  if (isFirstOnly || first.type !== 'answer' || searchCall === -1) {
    return;
  }

  const afterSearch: StoredRecord[] = [
    { kind: 'answer', message: first.message },
    { kind: 'result', call: searchCall, text: loadedToolName, loads: [loadedToolName] },
  ];
  const second = await sendStep('load', 2, nonce, afterSearch);
  const tideCall = findCall(second, loadedToolName);

  if (second.type !== 'answer' || tideCall === -1) {
    return;
  }

  await sendStep('load', 3, nonce, [
    ...afterSearch,
    { kind: 'answer', message: second.message },
    { kind: 'result', call: tideCall, text: 'The next high tide at Dunmore pier is at 14:32.' },
  ]);
}

// Both nonces have one length, so both openings are the same size. --only names one sequence, to
// run again only the sequence that misfired.
const only = args.find((arg) => arg.startsWith('--only='))?.slice('--only='.length);

if (only === undefined || only === 'control') {
  await runControl(`${stamp}-c`);
}

if (only === undefined || only === 'load') {
  await runLoad(`${stamp}-l`);
}
await broker.stop(true);

const comparisons = [
  comparePrefix('control 1 to 2', findPayload('control', 1), findPayload('control', 2)),
  comparePrefix('load 1 to 2', findPayload('load', 1), findPayload('load', 2)),
  comparePrefix('load 2 to 3', findPayload('load', 2), findPayload('load', 3)),
];

const result = {
  route: routeName,
  model: route.profile.model,
  isDry,
  requestsSentInAll: countSent(),
  rows,
  comparisons,
  sentToolNames: payloads[0] === undefined ? [] : readNames(payloads[0].body),
};

writeFileSync(join(runFolder, 'result.json'), JSON.stringify(result, null, 2));
writeFileSync(join(runFolder, 'payloads.json'), JSON.stringify(payloads, null, 2));
console.log(JSON.stringify(result, null, 1));
process.exit(0);

function findPayload(sequence: string, step: number): Payload | undefined {
  return payloads.findLast((payload) => payload.sequence === sequence && payload.step === step);
}

function readNames(body: Record<string, unknown>): string[] {
  const input: { type?: unknown; tools?: unknown }[] = Array.isArray(body['input']) ? body['input'] : [];
  const tools = [
    ...(Array.isArray(body['tools']) ? body['tools'] : []),
    ...input.flatMap((item) => (item.type === 'additional_tools' && Array.isArray(item.tools) ? item.tools : [])),
  ];

  return tools.map((tool: { name?: unknown; defer_loading?: unknown }) => `${String(tool.name)}${tool.defer_loading === true ? ' (deferred)' : ''}`);
}

// Whether the later request repeats the earlier one's bytes up to its new messages: every field
// but the message list, then each earlier message, as sent and with the cache markers taken out.
function comparePrefix(label: string, earlier: Payload | undefined, later: Payload | undefined): unknown {
  if (earlier === undefined || later === undefined) {
    return { label, compared: false };
  }

  const listKey = route.profile.api === 'anthropic-messages' ? 'messages' : 'input';
  const keys = [...new Set([...Object.keys(earlier.body), ...Object.keys(later.body)])].filter((key) => key !== listKey);
  const differentKeys = keys.filter((key) => JSON.stringify(earlier.body[key]) !== JSON.stringify(later.body[key]));
  const earlierList: unknown[] = Array.isArray(earlier.body[listKey]) ? earlier.body[listKey] : [];
  // The package ends each request with the effort: an empty system message on the Messages API and
  // a configuration_update item on the Responses API. It sits after every cache breakpoint and
  // moves to the end of each later request, so the earlier request's copy is left out here.
  const hasTrailingEffort = isEffortItem(earlierList.at(-1));
  const earlierItems = hasTrailingEffort ? earlierList.slice(0, -1) : earlierList;
  const laterItems: unknown[] = Array.isArray(later.body[listKey]) ? later.body[listKey] : [];
  const sameAsSent = earlierItems.filter((item, index) => JSON.stringify(item) === JSON.stringify(laterItems[index])).length;
  const sameWithoutMarkers = earlierItems.filter(
    (item, index) => JSON.stringify(removeCacheMarkers(item)) === JSON.stringify(removeCacheMarkers(laterItems[index])),
  ).length;

  return {
    label,
    compared: true,
    differentKeys,
    hasTrailingEffort,
    earlierItems: earlierItems.length,
    laterItems: laterItems.length,
    sameAsSent,
    sameWithoutMarkers,
  };
}

function isEffortItem(item: unknown): boolean {
  if (typeof item !== 'object' || item === null) {
    return false;
  }

  const fields = new Map(Object.entries(item));
  const content = fields.get('content');

  return fields.get('type') === 'configuration_update' || (fields.get('role') === 'system' && Array.isArray(content) && content.length === 0);
}

function removeCacheMarkers(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((entry) => removeCacheMarkers(entry));
  }

  if (typeof value !== 'object' || value === null) {
    return value;
  }

  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'cache_control').map(([key, entry]) => [key, removeCacheMarkers(entry)]));
}
