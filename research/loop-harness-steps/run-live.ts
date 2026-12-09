import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildPNG } from './build-png.ts';
import { readRecords } from './read-records.ts';
import type { HostOptions } from './run-host.ts';
import { startScriptedModel } from './start-scripted-model.ts';
import type { AnswerMessage, ModelCallUsage } from './types.ts';

// The rows that call a live model. The plan token comes in LIVE_PLAN_TOKEN and stays in this
// process: a local stand-in for the credential broker puts it on each request, and the guest holds
// only the stand-in that the design gives it.
interface Variant {
  readonly nonce: string;
  readonly kill?: HostOptions['kill'];
  readonly effort?: 'low' | 'high';
  readonly host?: Partial<HostOptions>;
  readonly turns?: { key: string; text: string; images?: number[] }[];
}

const token = process.env.LIVE_PLAN_TOKEN ?? '';
const filler = 'The lighthouse keeper logs the tide every hour. '.repeat(400);
const stamp = process.env.LIVE_STAMP ?? String(Date.now());
const describeImages = 'You describe images in one short sentence, naming the colour of each. Call no tool.';
const variants: Record<string, Variant> = {
  // one turn with tools, a new guest process for each step
  turn: { nonce: `${stamp}-1` },
  // the host dies after every result of the first round is stored and before its step commit
  'kill-K9-H': { nonce: `${stamp}-2`, kill: { point: 'K9', target: 'H', times: 1 } },
  // the first guest dies after its stream ends, so a second guest process sends the same input
  'kill-K4-G': { nonce: `${stamp}-3`, kill: { point: 'K4', target: 'G', times: 1 }, effort: 'high' },
  // 4 turns on a profile that takes 2 images in one request: the third turn passes the limit
  images: {
    nonce: `${stamp}-4`,
    host: { imageLimit: { count: 2, bytes: 1_000_000 }, systemText: describeImages },
    turns: [
      { key: 'turn-1', text: 'Here are 2 swatches.', images: [1, 2] },
      { key: 'turn-2', text: 'Which of the 2 was darker?' },
      { key: 'turn-3', text: 'Here is 1 more swatch.', images: [3] },
      { key: 'turn-4', text: 'How many swatches can you still see?' },
    ],
  },
  // one request with more images than the first image limit in the provider's docs
  'too-many-images': {
    nonce: `${stamp}-5`,
    host: { systemText: describeImages },
    turns: [{ key: 'turn-1', text: 'How many swatches is this?', images: Array.from({ length: 101 }, (_unused, index) => index + 1) }],
  },
  'far-too-many-images': {
    nonce: `${stamp}-6`,
    host: { systemText: describeImages },
    turns: [{ key: 'turn-1', text: 'How many swatches is this?', images: Array.from({ length: 601 }, (_unused, index) => index + 1) }],
  },
};

const effects = startScriptedModel();
const seen: { status: number; path: string; sentStandIn: boolean; hadAPIKeyHeader: boolean; error?: string }[] = [];

// Stands in for the credential broker: it puts the plan token in the bearer header of a request
// that carries the stand-in, on a path only this process and its guests know. It refuses every
// other request, so no other local program can spend the plan through it.
const brokerPath = `/${randomUUID()}`;
// `LIVE_UPSTREAM=scripted` sends the rows to the scripted model, which checks the stand-in broker
// with no live request.
const upstreamOrigin = process.env.LIVE_UPSTREAM === 'scripted' ? effects.url : 'https://api.anthropic.com';

async function forwardRequest(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  const path = url.pathname.slice(brokerPath.length);
  const entry = {
    status: 0,
    path,
    sentStandIn: headers.get('authorization') === 'Bearer sk-ant-oat-broker-placeholder',
    hadAPIKeyHeader: headers.has('x-api-key'),
  };

  if (!url.pathname.startsWith(`${brokerPath}/`) || !entry.sentStandIn) {
    return new Response('refused', { status: 403 });
  }

  headers.set('authorization', `Bearer ${token}`);
  headers.delete('host');
  headers.delete('content-length');
  headers.delete('accept-encoding');
  const upstream = await fetch(`${upstreamOrigin}${path}${url.search}`, {
    method: request.method,
    headers,
    body: await request.arrayBuffer(),
  });
  const answerHeaders = new Headers(upstream.headers);
  answerHeaders.delete('content-encoding');
  answerHeaders.delete('content-length');

  if (upstream.status >= 400) {
    const text = await upstream.text();
    seen.push({ ...entry, status: upstream.status, error: text.slice(0, 600) });

    return new Response(text, { status: upstream.status, headers: answerHeaders });
  }

  seen.push({ ...entry, status: upstream.status });

  return new Response(upstream.body, { status: upstream.status, headers: answerHeaders });
}

function countKills(clientFile: string): number {
  return readFileSync(clientFile, 'utf8')
    .split('\n')
    .filter((line) => line.includes('"type":"kill"')).length;
}

const broker = Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 0, fetch: forwardRequest });
const runsFolder = join(import.meta.dir, 'runs');
mkdirSync(runsFolder, { recursive: true });

interface Payload {
  headers: Record<string, string>;
  bodySha256: string;
  body: { system?: { text?: string }[]; tools?: { name?: string }[]; messages?: unknown[] };
}

for (const name of process.argv.slice(2)) {
  const variant = variants[name];

  if (variant === undefined) {
    throw new Error(`no variant ${name}`);
  }

  const folder = mkdtempSync(join(tmpdir(), 'loop-steps-live-'));
  const clientFile = join(folder, 'client.jsonl');
  const payloadFile = join(folder, 'payloads.jsonl');
  writeFileSync(clientFile, '');
  writeFileSync(payloadFile, '');
  effects.reset({});
  seen.length = 0;
  const turns = variant.turns ?? [{ key: 'turn-1', text: 'When is high tide?' }];
  let outcome = 'stuck';
  let turn = 0;
  let starts = 0;
  let hasKilled = false;

  while (starts < 8 && turn < turns.length) {
    starts += 1;
    const user = turns[turn] ?? { key: 'none', text: '' };
    const options: HostOptions = {
      folder,
      effectURL: effects.url,
      clientFile,
      payloadFile,
      profile: {
        harness: 'loop',
        api: 'anthropic-messages',
        model: 'claude-haiku-5-5',
        baseURL: `${broker.url.origin}${brokerPath}`,
        effort: variant.effort ?? 'low',
        cacheLifetime: 'short',
        credential: { kind: 'claude_plan' },
      },
      user: {
        key: user.key,
        text: user.text,
        ...(user.images === undefined ? {} : { images: user.images.map((seed) => buildPNG(seed, 32)) }),
      },
      systemSuffix: `\n\nReference ${variant.nonce}:\n${filler}`,
      retryDelayMs: 500,
      ...variant.host,
      ...(variant.kill === undefined || hasKilled ? {} : { kill: variant.kill }),
    };
    const { LIVE_PLAN_TOKEN: _token, ...environment } = process.env;
    const killsBefore = countKills(clientFile);
    const host = Bun.spawn(['bun', join(import.meta.dir, 'run-host.ts')], {
      env: { ...environment, HOST_OPTIONS: JSON.stringify(options) },
      stdout: 'pipe',
      stderr: 'inherit',
    });
    let isTimedOut = false;
    const timer = setTimeout(() => {
      isTimedOut = true;
      host.kill('SIGKILL');
    }, 240_000);
    const output = await new Response(host.stdout).text();
    await host.exited;
    clearTimeout(timer);
    hasKilled = hasKilled || variant.kill !== undefined;

    if (isTimedOut) {
      outcome = 'failed: the watchdog stopped a host that ran 240 s';
      break;
    }

    if (host.signalCode === 'SIGKILL') {
      // only a kill that the row asked for, and that the host logged, starts the host again
      if (countKills(clientFile) === killsBefore) {
        outcome = 'failed: the host died with no kill of this row';
        break;
      }

      continue;
    }

    const last = output.trim().split('\n').at(-1) ?? '';
    outcome = last.startsWith('{') ? (JSON.parse(last) as { outcome: string }).outcome : `stuck (exit ${host.exitCode})`;
    turn += 1;

    if (outcome !== 'done') {
      break;
    }
  }

  if (variant.kill !== undefined && countKills(clientFile) === 0) {
    outcome = 'failed: the row ended with no kill';
  }

  const payloads = readFileSync(payloadFile, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as Payload);
  const { records, actions } = readRecords(folder);
  const result = {
    variant: name,
    outcome,
    hostStarts: starts,
    toolRuns: effects.toolRuns,
    actions: actions.map((action) => `${action.tool} ${action.status}`),
    broker: seen,
    requests: payloads.map((payload) => {
      const text = JSON.stringify(payload.body.messages ?? []);

      return {
        bodySha256: payload.bodySha256.slice(0, 12),
        userAgent: payload.headers['user-agent'],
        beta: payload.headers['anthropic-beta'],
        authorization: payload.headers.authorization ?? null,
        systemBlocks: payload.body.system?.length ?? 0,
        firstSystemLine: payload.body.system?.[0]?.text?.slice(0, 70) ?? null,
        toolNames: payload.body.tools?.map((tool) => tool.name) ?? null,
        messages: payload.body.messages?.length ?? 0,
        images: text.split('"type":"image"').length - 1,
        markers: text.split('dropped-image').length - 1,
      };
    }),
    answers: records
      .filter((record) => record.kind === 'model.message')
      .map((record) => {
        const usage = record.payload.usage as ModelCallUsage;
        const message = record.erasable.message as AnswerMessage;

        return {
          ...usage,
          stop: record.payload.stop,
          blocks: message.content.map((block) => block.type),
          signedBlocks: message.content.filter((block) => 'signature' in block && block.signature !== undefined).map((block) => block.type),
          callNames: message.content.flatMap((block) => (block.type === 'call' ? [block.name] : [])),
          text: message.content.flatMap((block) => (block.type === 'text' ? [block.text.slice(0, 160)] : [])).join(' '),
        };
      }),
    ends: records
      .filter((record) => record.kind === 'model.request_ended')
      .map((record) => ({ ...record.payload, detail: String(record.erasable.detail ?? '').slice(0, 400) })),
    recordKinds: records.map((record) => record.kind).join(' '),
  };
  console.log(JSON.stringify(result, null, 1));
  writeFileSync(join(runsFolder, `live-${name}.json`), JSON.stringify({ ...result, payloads }, null, 2));
  rmSync(folder, { recursive: true, force: true });
}

await effects.stop();
await broker.stop(true);
process.exit(0);
