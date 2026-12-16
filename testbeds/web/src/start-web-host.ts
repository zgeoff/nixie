import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, normalize, sep } from 'node:path';
import type { APIHandler } from '@heynixie/api';
import { createAPIHandler } from '@heynixie/api';
import { conversation } from '@heynixie/conversation';
import type { ReadInput } from '@heynixie/conversation';
import { install, start, systemClock } from '@heynixie/core';
import type {
  Actor,
  CallResult,
  Client,
  Decision,
  JsonValue,
  OperationsOf,
  PolicyCall,
  Store,
} from '@heynixie/core';
import { openLocalKeyRing } from '@heynixie/events';
import { modelLoop } from '@heynixie/model-loop';
import type { ModelProvider, ToolSpec } from '@heynixie/model-loop';
import { notebook } from '@heynixie/notebook';
import type { WriteNoteInput } from '@heynixie/notebook';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { CONVERSATION_THREAD_ID, buildConversationThread } from './build-conversation-thread.ts';

export interface WebHostOptions {
  readonly provider: ModelProvider;

  // the folder the web client's build wrote
  readonly webFolder: string;

  // A note whose title holds this word waits for the owner.
  readonly holdWord: string;

  // 0 picks a free port
  readonly port: number;
}

const NOTEBOOK_TOOLS: readonly ToolSpec[] = [
  {
    name: 'notebook_write',
    description: 'Writes a note in the notebook.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string' },
        body: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        isPrivate: { type: 'boolean' },
      },
      required: ['title', 'body', 'tags', 'isPrivate'],
    },
    operation: 'notebook.write',
  },
];

const ASSISTANT_GRANT = ['conversation.read', 'notebook.write'] as const;

type HostOperations = OperationsOf<ReturnType<typeof buildFeatures>>;

type AssistantClient = Client<Pick<HostOperations, (typeof ASSISTANT_GRANT)[number]>>;

interface Binding {
  assistant: AssistantClient | null;
  api: APIHandler | null;
}

// The conversation, notebook and model loop on SQLite in a temp folder, the API wired as a
// distribution wires it, and the client's build beside it, on 127.0.0.1 with a random token. A
// restart keeps the file and the port, so a browser sees nixie go away and come back.
export async function startWebHost(options: WebHostOptions) {
  const folder = mkdtempSync(join(tmpdir(), 'web-testbed-'));
  const dataPath = join(folder, 'nixie.db');
  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));
  const token = crypto.randomUUID() + crypto.randomUUID();
  const binding: Binding = { assistant: null, api: null };
  const plan = { ...options, dataPath, keyRing, binding, token };
  const actors = installHost(plan);

  let host = await openHost(plan, actors);

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: options.port,
    idleTimeout: 0,
    fetch: (request) => answerRequest(plan, request),
  });

  return {
    url: `http://127.0.0.1:${String(server.port)}`,
    token,

    // what the owner's activity log holds, for checks
    history: () => host.history({ limit: 1000 }),
    restart: async () => {
      binding.assistant = null;
      binding.api = null;

      await host.stop();

      host = await openHost(plan, actors);
    },
    stop: async () => {
      binding.api = null;

      await server.stop(true);
      await host.stop();

      rmSync(folder, { recursive: true, force: true });
    },
  };
}

interface HostPlan extends WebHostOptions {
  readonly dataPath: string;
  readonly keyRing: ReturnType<typeof openLocalKeyRing>;
  readonly binding: Binding;
  readonly token: string;
}

interface HostActors {
  readonly owner: Actor;
  readonly assistant: Actor;
}

function buildFeatures(plan: HostPlan, actors: HostActors | null) {
  const inbox = conversation();

  const readMessages = (input: ReadInput) => {
    const assistant = plan.binding.assistant;

    return assistant === null
      ? Promise.resolve({ kind: 'stopped' } as const)
      : assistant.call('conversation.read', input);
  };

  const dispatch = (name: string, input: JsonValue): Promise<CallResult<unknown>> => {
    const assistant = plan.binding.assistant;

    return assistant === null
      ? Promise.resolve({ kind: 'stopped' })
      : toUntypedCall(assistant)(name, input);
  };

  const loop = modelLoop({
    provider: plan.provider,
    dispatch,
    threads: [
      buildConversationThread(inbox, readMessages, {
        assistantID: actors?.assistant.actorID ?? '',
      }),
    ],
    system: 'You help.',
    tools: NOTEBOOK_TOOLS,
    onUpdate: (update) => {
      plan.binding.api?.writeUpdate(update);
    },
    settings: { everyMs: 50 },
  });

  return [inbox, notebook(), loop] as const;
}

type UntypedCall = (operation: string, input: unknown) => Promise<CallResult<unknown>>;

interface UntypedClient {
  readonly call: UntypedCall;
}

// Names an operation as plain data, as the API and the loop do; core's grant and the operation's
// own parse judge it.
function toUntypedCall<Ops>(client: Client<Ops>): UntypedCall;

function toUntypedCall(client: UntypedClient): UntypedCall {
  return client.call;
}

function installHost(plan: HostPlan): HostActors {
  const store = openStore(plan.dataPath);

  const installed = install(
    { store, keyRing: plan.keyRing, clock: systemClock, features: buildFeatures(plan, null) },
    [{ role: 'owner' }, { role: 'assistant' }],
  );

  store.close();

  if (installed.kind !== 'installed') {
    throw new Error(`install refused: ${installed.reason}: ${installed.detail}`);
  }

  const [owner, assistant] = installed.actors;

  if (owner === undefined || assistant === undefined) {
    throw new Error('install made too few actors');
  }

  return { owner, assistant };
}

function openStore(dataPath: string): Store {
  const opened = openSqliteStore(dataPath);

  if (opened.kind !== 'opened') {
    throw new Error(`store at ${dataPath} did not open: ${opened.kind}`);
  }

  return opened.store;
}

const OWNER_GRANT = [
  'conversation.post',
  'conversation.read',
  'conversation.forget',
  'loop.interrupt',
] as const;

async function openHost(plan: HostPlan, actors: HostActors) {
  const allow: Decision = { kind: 'allow' };

  const started = await start(async (scope) => ({
    store: await scope.open('store', () => openStore(plan.dataPath)),
    keyRing: plan.keyRing,
    clock: systemClock,
    features: buildFeatures(plan, actors),
    policy: {
      'conversation.post': () => allow,
      'conversation.read': () => allow,
      'conversation.forget': () => allow,
      'notebook.write': (call: PolicyCall<WriteNoteInput>): Decision =>
        call.input.title.includes(plan.holdWord)
          ? { kind: 'hold', reason: 'a note with this word waits for the owner' }
          : allow,
      'loop.interrupt': () => allow,
    },
  }));

  if (started.kind !== 'running') {
    throw new Error(`start failed at ${started.step}: ${started.error}`);
  }

  plan.binding.assistant = started.client(actors.assistant, ASSISTANT_GRANT);

  const ownerCall = toUntypedCall(started.client(actors.owner, OWNER_GRANT));

  plan.binding.api = createAPIHandler({
    authorize: (request) =>
      request.headers.get('authorization') === `Bearer ${plan.token}` ? actors.owner : null,
    callAs: () => ownerCall,
    settle: (actor, holdID, verdict) => started.settle(actor, holdID, verdict),
    holds: () => started.holds(),
    history: (query) => started.history(query),
    actors: () => started.actors(),
    clock: systemClock,
    threadID: CONVERSATION_THREAD_ID,
    pollMs: 100,
  });

  return started;
}

async function answerRequest(plan: HostPlan, request: Request): Promise<Response> {
  const pathname = new URL(request.url).pathname;

  if (pathname === '/rpc' || pathname.startsWith('/rpc/')) {
    const api = plan.binding.api;

    return api === null
      ? new Response('nixie is restarting', { status: 503 })
      : api.answerRequest(request);
  }

  const path = normalize(join(plan.webFolder, pathname));
  const asset = Bun.file(path);
  const isInside = path.startsWith(join(plan.webFolder, sep)) && pathname !== '/';
  const exists = isInside ? await asset.exists() : false;

  if (exists) {
    return new Response(asset);
  }

  // Every other path is a page of the client, which its router draws.
  return new Response(Bun.file(join(plan.webFolder, 'index.html')), {
    headers: { 'cache-control': 'no-store' },
  });
}
