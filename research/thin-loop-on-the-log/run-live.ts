import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readRecords } from './read-records.ts';
import type { GuestOptions } from './run-guest.ts';
import type { HostOptions } from './run-host.ts';
import { startScriptedModel } from './start-scripted-model.ts';

// The rows that call a live model: the cache across the steps of one turn, across a new process
// per step, with the Anthropic continuation on and off, and across a kill of the host. The model's
// key comes in MODEL_API_KEY and goes only into the guest's environment.
interface Variant {
  readonly guest: Partial<GuestOptions>;
  readonly nonce: string;
  readonly kill?: HostOptions['kill'];
}

const filler = 'The lighthouse keeper logs the tide every hour. '.repeat(400);
const stamp = process.env.LIVE_STAMP ?? String(Date.now());
const variants: Record<string, Variant> = {
  // one guest process for the whole turn
  'one-process': { guest: { mode: 'turn' }, nonce: `${stamp}-1` },
  // a new guest process for each step, on the prompt the row before cached
  'process-per-step': { guest: { mode: 'step' }, nonce: `${stamp}-1` },
  // a new guest process for each step, on a prompt no row sent before
  'process-per-step-fresh': { guest: { mode: 'step' }, nonce: `${stamp}-5` },
  'one-process-no-continuation': { guest: { mode: 'turn', disableContinuation: true }, nonce: `${stamp}-2` },
  'process-per-step-no-continuation': { guest: { mode: 'step', disableContinuation: true }, nonce: `${stamp}-2` },
  // each step in a new process, with reasoning asked for, so a signed block is stored and sent back
  signatures: { guest: { mode: 'step', reasoning: 'high' }, nonce: `${stamp}-4` },
  'kill-K9-H': {
    guest: { mode: 'turn' },
    nonce: `${stamp}-3`,
    kill: { point: 'K9', target: 'H', times: 1, step: 1 },
  },
};

const [providerName = 'anthropic', ...names] = process.argv.slice(2);
const base: Omit<GuestOptions, 'socketPath'> =
  providerName === 'anthropic'
    ? { provider: 'anthropic', modelID: 'claude-haiku-5-5', mode: 'turn', reasoning: 'low', reportsPayloads: true }
    : {
        provider: 'openai-codex',
        modelID: process.env.LIVE_OPENAI_MODEL ?? 'gpt-6-luna',
        mode: 'turn',
        reasoning: 'low',
        reportsPayloads: true,
        planRouteURL: process.env.LIVE_PLAN_ROUTE_URL ?? 'http://127.0.0.1:18789/codex-plan/responses',
      };
const effects = startScriptedModel();
const runsFolder = join(import.meta.dir, 'runs');
mkdirSync(runsFolder, { recursive: true });
let requestsUsed = 0;

interface Payload {
  system?: { text?: string }[] | string;
  instructions?: string;
  tools?: { name?: string }[];
  messages?: unknown[];
  input?: unknown[];
  thread?: { type?: string };
  prompt_cache_key?: string;
  previous_response_id?: string;
}

function summarisePayload(payload: Payload): object {
  const system = typeof payload.system === 'string' ? [{ text: payload.system }] : (payload.system ?? []);

  return {
    kind: payload.thread?.type === 'continue' ? 'continuation' : 'full',
    thread: payload.thread?.type ?? null,
    hasSystem: payload.system !== undefined || payload.instructions !== undefined,
    systemBlocks: system.length,
    systemChars: system.reduce((sum, block) => sum + (block.text?.length ?? 0), 0) + (payload.instructions?.length ?? 0),
    firstSystemLine: system[0]?.text?.slice(0, 80) ?? payload.instructions?.slice(0, 80) ?? null,
    toolNames: payload.tools?.map((tool) => tool.name) ?? null,
    messageCount: (payload.messages ?? payload.input ?? []).length,
    hasPromptCacheKey: payload.prompt_cache_key !== undefined,
    hasPreviousResponseID: payload.previous_response_id !== undefined,
  };
}

for (const name of names) {
  const variant = variants[name];

  if (variant === undefined) {
    throw new Error(`no variant ${name}`);
  }

  const folder = mkdtempSync(join(tmpdir(), 'thin-loop-live-'));
  const clientFile = join(folder, 'client.jsonl');
  writeFileSync(clientFile, '');
  effects.reset({});
  let outcome = 'stuck';

  for (const start of [1, 2]) {
    const options: HostOptions = {
      folder,
      effectURL: effects.url,
      clientFile,
      guest: { ...base, ...variant.guest, sessionID: `live-${variant.nonce}` },
      user: { key: 'turn-1', text: 'When is high tide?' },
      systemSuffix: `\n\nReference ${variant.nonce}:\n${filler}`,
      maxRetries: 0,
      ...(variant.kill !== undefined && start === 1 ? { kill: variant.kill } : {}),
    };
    const host = Bun.spawn(['bun', join(import.meta.dir, 'run-host.ts')], {
      env: { ...process.env, HOST_OPTIONS: JSON.stringify(options) },
      stdout: 'pipe',
      stderr: 'inherit',
    });
    const timer = setTimeout(() => host.kill('SIGKILL'), 240_000);
    const output = await new Response(host.stdout).text();
    await host.exited;
    clearTimeout(timer);

    if (host.signalCode === 'SIGKILL' && variant.kill !== undefined && start === 1) {
      continue;
    }

    const last = output.trim().split('\n').at(-1) ?? '';
    outcome = last.startsWith('{') ? (JSON.parse(last) as { outcome: string }).outcome : `stuck (${host.signalCode})`;
    break;
  }

  const events = readFileSync(clientFile, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as { type: string; payload?: Payload });
  const payloads = events.filter((event) => event.type === 'payload').map((event) => event.payload ?? {});
  const records = readRecords(folder);
  requestsUsed += payloads.length;
  const result = {
    variant: name,
    provider: providerName,
    outcome,
    toolRuns: effects.toolRuns,
    requests: payloads.map((payload) => summarisePayload(payload)),
    usage: records
      .filter((record) => record.kind === 'assistant')
      .map((record) => {
        const body = record.body as {
          usage: { input: number; output: number; cacheRead: number; cacheWrite: number; reasoning?: number };
          content: { type: string; thinkingSignature?: string; textSignature?: string; thoughtSignature?: string }[];
        };

        return {
          input: body.usage.input,
          cacheRead: body.usage.cacheRead,
          cacheWrite: body.usage.cacheWrite,
          output: body.usage.output,
          reasoning: body.usage.reasoning ?? null,
          blocks: body.content.map((block) => block.type),
          signedBlocks: body.content.filter(
            (block) =>
              block.thinkingSignature !== undefined ||
              block.textSignature !== undefined ||
              block.thoughtSignature !== undefined,
          ).length,
        };
      }),
    failures: records
      .filter((record) => record.kind === 'request_failed' || record.kind === 'turn_failed')
      .map((record) => JSON.stringify(record.body).slice(0, 300)),
    recordKinds: records.map((record) => record.kind).join(' '),
  };
  console.log(JSON.stringify(result, null, 1));
  writeFileSync(join(runsFolder, `live-${providerName}-${name}.json`), JSON.stringify({ ...result, payloads }, null, 2));
  rmSync(folder, { recursive: true, force: true });
}

console.log(JSON.stringify({ liveRequestsUsed: requestsUsed }));
await effects.stop();
process.exit(0);
