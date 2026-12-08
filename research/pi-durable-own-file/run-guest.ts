import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { connectHost } from './connect-host.ts';
import { loadLibrary } from './load-library.ts';
import type { KillPoint } from './types.ts';

// The guest process of the spike: it runs the harness with its store on the host, and one turn of
// the shared scenario against the model at `MODEL_URL`. Each tool runs on the host. It prints how
// the turn's input settled. With `LIVE` on, the model is a real one, and the guest notes each
// request it sends, with every credential cut out.
const folder = process.argv[2];
const modelURL = process.env['MODEL_URL'];

if (folder === undefined || modelURL === undefined) {
  throw new Error('pass the folder that holds the socket, and set MODEL_URL');
}

const killPoint = (process.env['KILL_POINT'] ?? 'none') as KillPoint;
const modelID = process.env['MODEL_ID'] ?? 'claude-haiku-5-5';
const turnID = process.env['TURN_ID'] ?? 'turn-1';
const isLive = process.env['LIVE'] === 'on';
const providerID = process.env['PROVIDER'] ?? 'anthropic';
const hasPlanShim = providerID === 'openai-codex' && process.env['PLAN_SHIM'] !== 'off';
const library = await loadLibrary();
const { createRegistry, defineExtension, defineTool, Harness, hook, ToolTask } = library.durable;
const { obj, str } = library.schema;
const context = library.context.BACKGROUND_CONTEXT;
const host = await connectHost(join(folder, 'store.sock'));
const firedPath = join(folder, 'fired');

const secretHeaders = new Set(['authorization', 'x-api-key', 'cookie', 'chatgpt-account-id']);

// Cuts a request down to what a table needs: header names with each credential cut out, and the
// body with every long text shortened.
function describeRequest(url: string, headers: Headers, body: string): string {
  const shown: Record<string, string> = {};

  for (const [name, value] of headers) {
    shown[name] = secretHeaders.has(name) || /bearer |sk-ant|eyJ/iu.test(value) ? '[redacted]' : value;
  }

  let shortened: unknown = `not JSON: ${body.slice(0, 40)}`;

  try {
    shortened = JSON.parse(body === '' ? 'null' : body, (_key, value: unknown) =>
      typeof value === 'string' && value.length > 200 ? `${value.slice(0, 200)}… (${value.length} characters)` : value,
    );
  } catch {
    // a body in another encoding is noted by its first bytes
  }

  return JSON.stringify({ url, headers: shown, bodyBytes: body.length, body: shortened });
}

// Holds a model request before it leaves the guest, at the 2 kill points that sit before a send.
const sendRequest = globalThis.fetch;
globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = input instanceof Request ? input.url : String(input);

  if (!url.startsWith(modelURL)) {
    return sendRequest(input, init);
  }

  const sent = input instanceof Request ? await input.clone().text() : (init?.body ?? '');
  // the plan provider compresses its body, so the guest reads a copy of the text
  const body = sent instanceof Uint8Array ? new TextDecoder().decode(Bun.zstdDecompressSync(sent)) : String(sent);
  const last = body.slice(body.lastIndexOf('"role":"user"'));
  // a live model names its own tool calls, so a live request is told apart by the tools' answers
  const hasLookups = isLive ? body.includes(' is a-1') && !body.includes('noted:') : last.includes('"tool_use_id":"toolu_a"');
  const isFirst = isLive ? !body.includes(' is a-1') : !last.includes('"tool_result"');

  if (!existsSync(firedPath) && ((killPoint === 'K1' && isFirst) || (killPoint === 'K9' && hasLookups))) {
    writeFileSync(firedPath, killPoint);
    await new Promise(() => undefined);
  }

  if (!isLive) {
    return sendRequest(input, init);
  }

  const headers = new Headers(input instanceof Request ? input.headers : init?.headers);
  let sentURL = url;

  // The plan provider sends its token as the bearer and asks for `<base>/codex/responses`. The
  // gateway takes the route key as the bearer and answers `<route>/responses`.
  if (hasPlanShim) {
    sentURL = url.replace('/codex/responses', '/responses');
    headers.set('authorization', `Bearer ${process.env['ROUTE_KEY'] ?? ''}`);
    headers.delete('chatgpt-account-id');
  }

  // the gateway reads the body to check its model, and reads no compressed one
  const isPlain = hasPlanShim && process.env['PLAN_UNZIP'] !== 'off';

  if (isPlain) {
    headers.delete('content-encoding');
  }

  await host.call('note', ['requests', describeRequest(sentURL, headers, body)]);

  return sendRequest(sentURL, {
    method: 'POST',
    headers,
    body: isPlain || !(sent instanceof Uint8Array) ? body : sent,
    signal: init?.signal ?? null,
  });
}, sendRequest);

function defineLookup(name: string, replay: 'safe' | 'unsafe') {
  return defineTool({
    name,
    description: `Looks up a value with ${name}`,
    parameters: obj({ key: str() }),
    replay,
    execute: async (args) => ({
      output: [{ type: 'text', text: await host.call<string>('runTool', [name, args]) }],
    }),
  });
}

const writeNote = defineTool({
  name: 'write_note',
  description: 'Writes a note',
  parameters: obj({ text: str() }),
  replay: 'unsafe',
  execute: async (args) => ({
    output: [{ type: 'text', text: await host.call<string>('runTool', ['write_note', args]) }],
  }),
});

const registry = createRegistry();
registry.install(
  defineExtension({
    name: 'scenario',
    tools: [
      defineLookup('lookup_a', 'safe'),
      defineLookup('lookup_b', 'unsafe'),
      defineLookup('lookup_c', 'safe'),
      writeNote,
    ],
    hooks: [
      hook(ToolTask, {
        beforeTool: async (call) => {
          await host.call('note', ['hooks', `beforeTool ${call.name}`]);

          return undefined;
        },
        afterTool: async (call, result) => {
          await host.call('note', ['hooks', `afterTool ${call.name} ${result.isError === true ? 'error' : 'ok'}`]);

          return undefined;
        },
      }),
    ],
  }),
);

// A token in the shape the plan provider reads: 3 parts, the middle one a JSON object that holds
// an account ID. It is no credential: the gateway holds the real one.
function writeStandInToken(): string {
  const payload = { 'https://api.openai.com/auth': { chatgpt_account_id: 'stand-in-account' } };

  return `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify(payload))}.${btoa('stand-in')}`;
}

async function createLiveModels() {
  const modelURL = process.env['MODEL_URL'] ?? '';

  if (providerID === 'openai-codex') {
    const { openaiCodexProvider } = await import('@earendil-works/pi-ai/providers/openai-codex');
    const provider = openaiCodexProvider();
    const credential = { type: 'oauth' as const, access: writeStandInToken(), refresh: 'stand-in', expires: Date.now() + 86_400_000 };
    const models = library.models.createModels({
      credentials: {
        read: async () => credential,
        list: async () => [{ providerId: providerID, type: 'oauth' as const }],
        modify: async () => credential,
        delete: async () => undefined,
      },
    });
    models.setProvider({
      ...provider,
      getModels: () => provider.getModels().map((model) => ({ ...model, baseUrl: modelURL })),
    });

    return models;
  }

  const provider = library.anthropic.anthropicProvider();
  const models = library.models.createModels();
  models.setProvider({
    ...provider,
    getModels: () =>
      provider.getModels().map((model) => ({
        ...model,
        // the scripted model sits at another address, where the provider leaves threads off
        ...(isLive ? {} : { baseUrl: modelURL }),
        compat: {
          ...model.compat,
          ...(isLive && process.env['THREADS'] !== 'off' ? {} : { supportsMessageThreads: process.env['THREADS'] !== 'off' }),
        },
      })),
  });

  return models;
}

const models = await createLiveModels();

const harness = await Harness.open(
  host.storage,
  {
    models,
    registry,
    settings: {
      restartLimit: Number(process.env['RESTART_LIMIT'] ?? '5'),
      retry: { maxRetries: Number(process.env['MAX_RETRIES'] ?? '3'), baseDelayMs: 2000 },
      // a live request is sent once, and over plain HTTP, so each one is counted
      ...(isLive ? { stream: { maxRetries: 0, transport: 'sse' as const } } : {}),
    },
    onReport: (report) => {
      console.error(`report ${report.kind}`);
    },
  },
  context,
);

void harness.closed.then(() => {
  console.error('the harness closed');
  process.exit(3);
});

const root = await harness.root(context, {
  agent: {
    model: { provider: providerID, modelId: modelID },
    instructions: process.env['INSTRUCTIONS'] ?? 'You are the scenario agent.',
  },
});

// what a client that watches the conversation sees of the answer in flight
const watch = await root.watch(context);
let lastSeen = '';
watch.start(async (call) => {
  if (call.kind !== 'value') {
    return;
  }

  const live = call.value.docs['pi.live'] as { generation?: { message?: { content?: unknown } } } | undefined;
  const seen = JSON.stringify(live?.generation?.message?.content ?? null);

  if (seen !== lastSeen) {
    lastSeen = seen;
    await host.call('note', ['client-saw', seen]).catch(() => undefined);
  }
});

harness.resume();

const submission = await root.submit(
  {
    type: 'input',
    content: process.env['TURN_TEXT'] ?? 'Look up alpha, beta and gamma, note them, then answer.',
    requestId: turnID,
  },
  context,
);
const settled = await submission.wait(context);
console.log(
  JSON.stringify({ status: settled.status, type: settled.type, reason: 'reason' in settled ? settled.reason : undefined }),
);
process.exit(0);
