import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { APIHandler } from '@heynixie/api';
import { createAPIHandler } from '@heynixie/api';
import type { ContractClient } from '@heynixie/contract';
import { buildRPCLink, clientHeaderName } from '@heynixie/contract';
import { conversation } from '@heynixie/conversation';
import type { ReadInput } from '@heynixie/conversation';
import { install, operation, start, systemClock } from '@heynixie/core';
import type {
  Actor,
  CallResult,
  Client,
  Decision,
  Feature,
  JsonValue,
  Operation,
  OperationsOf,
  PolicyCall,
  Store,
} from '@heynixie/core';
import type { ManualClock } from '@heynixie/core/test-utils';
import { openLocalKeyRing } from '@heynixie/events';
import { modelLoop } from '@heynixie/model-loop';
import type { ModelProvider, ToolSpec } from '@heynixie/model-loop';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { createORPCClient } from '@orpc/client';
import { CONVERSATION_THREAD_ID, buildConversationThread } from './build-conversation-thread.ts';

export interface APIHostOptions {
  readonly clock: ManualClock;
  readonly provider: ModelProvider;

  // A notes.write whose text holds this word waits for the owner.
  readonly holdWord: string;
}

// A synthetic token for a local test identity; nothing here listens on a network.
const OWNER_TOKEN = 'test-owner-token';

const NOTE_TOOLS: readonly ToolSpec[] = [
  {
    name: 'notes_write',
    description: 'Writes a note.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    operation: 'notes.write',
  },
  {
    name: 'notes_clear',
    description: 'Removes every note.',
    inputSchema: { type: 'object', properties: {} },
    operation: 'notes.clear',
  },
];

const ASSISTANT_GRANT = ['conversation.read', 'notes.write', 'notes.clear'] as const;

type HostOperations = OperationsOf<ReturnType<typeof buildFeatures>>;

type AssistantClient = Client<Pick<HostOperations, (typeof ASSISTANT_GRANT)[number]>>;

interface Binding {
  assistant: AssistantClient | null;
}

interface HostPlan extends APIHostOptions {
  readonly dataPath: string;
  readonly keyRing: ReturnType<typeof openLocalKeyRing>;
  readonly binding: Binding;
  readonly api: { current: APIHandler | null };
}

// conversation, the model loop and a stand-in notes feature on a real SQLite file, with the API
// wired as a distribution wires it: every call through the owner's granted client, and the loop's
// updates into the API. The test client sends each request to the handler with no socket.
export async function startAPIHost(options: APIHostOptions) {
  const folder = mkdtempSync(join(tmpdir(), 'api-testbed-'));
  const dataPath = join(folder, 'nixie.db');
  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));

  const plan: HostPlan = {
    ...options,
    dataPath,
    keyRing,
    binding: { assistant: null },
    api: { current: null },
  };

  const actors = installHost(plan);

  let host = await openHost(plan, actors);

  const sendRequest = (request: Request): Promise<Response> => {
    const api = plan.api.current;

    return api === null
      ? Promise.resolve(new Response('stopped', { status: 503 }))
      : api.answerRequest(request);
  };

  const buildClient = (headers: Record<string, string>): ContractClient =>
    createORPCClient<ContractClient>(
      buildRPCLink({
        baseURL: 'http://nixie.test',
        headers,
        fetch: (url, init) => sendRequest(new Request(url, init)),
      }),
    );

  return {
    actors,
    client: buildClient({ [clientHeaderName]: 'test', authorization: `Bearer ${OWNER_TOKEN}` }),
    signedOut: buildClient({ [clientHeaderName]: 'test' }),
    sendRequest,
    history: () => host.history({ limit: 1000 }),

    // Moves the clock past the loop's interval, and waits for its pass.
    runWorkers: async () => {
      await host.idle();

      options.clock.advance(1);

      await host.idle();
    },
    advance: () => {
      options.clock.advance(1);
    },
    idle: () => host.idle(),

    // Stops core and the API, and starts both again on the same file.
    restart: async () => {
      plan.binding.assistant = null;
      plan.api.current = null;

      await host.stop();

      host = await openHost(plan, actors);
    },
    stop: async () => {
      await host.stop();

      rmSync(folder, { recursive: true, force: true });
    },
  };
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
    tools: NOTE_TOOLS,
    onUpdate: (update) => {
      plan.api.current?.writeUpdate(update);
    },
    settings: { everyMs: 1 },
  });

  return [inbox, buildNotes(), loop] as const;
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

interface NoteOperations {
  readonly 'notes.write': Operation<{ readonly text: string }, { readonly noteID: string }>;
  readonly 'notes.clear': Operation<Readonly<Record<string, never>>, { readonly cleared: true }>;
}

function buildNotes(): Feature<NoteOperations> {
  return {
    name: 'notes',
    projections: [
      {
        owner: 'notes',
        name: 'notes',
        version: '1',
        kinds: ['notes.written'],
        reset: () => {},
        apply: () => {},
        forget: () => {},
      },
    ],
    operations: {
      'notes.write': operation<{ readonly text: string }, { readonly noteID: string }>({
        parse: (input) =>
          typeof input === 'object' &&
          input !== null &&
          'text' in input &&
          typeof input.text === 'string'
            ? { kind: 'valid', input: { text: input.text } }
            : { kind: 'invalid', issue: 'set text' },
        run: (tx, input) => {
          const noteID = tx.newID();

          tx.append({
            kind: 'notes.written',
            subject: { type: 'note', id: noteID },
            payload: { text: input.text },
          });

          return { noteID };
        },
      }),
      'notes.clear': operation<Readonly<Record<string, never>>, { readonly cleared: true }>({
        parse: () => ({ kind: 'valid', input: {} }),
        run: () => ({ cleared: true }),
      }),
    },
  };
}

function installHost(plan: HostPlan): HostActors {
  const store = openStore(plan.dataPath);

  const installed = install(
    { store, keyRing: plan.keyRing, clock: plan.clock, features: buildFeatures(plan, null) },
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
    clock: plan.clock,
    features: buildFeatures(plan, actors),
    policy: {
      'conversation.post': () => allow,
      'conversation.read': () => allow,
      'conversation.forget': () => allow,
      'notes.write': (call: PolicyCall<{ readonly text: string }>): Decision =>
        call.input.text.includes(plan.holdWord)
          ? { kind: 'hold', reason: 'a note about this waits for the owner' }
          : allow,
      'notes.clear': () => ({ kind: 'deny', reason: 'nobody clears the notes' }) as const,
      'loop.interrupt': () => allow,
      'loop.transcript': () => allow,
    },
  }));

  if (started.kind !== 'running') {
    throw new Error(`start failed at ${started.step}: ${started.error}`);
  }

  plan.binding.assistant = started.client(actors.assistant, ASSISTANT_GRANT);

  const ownerCall = toUntypedCall(started.client(actors.owner, OWNER_GRANT));

  plan.api.current = createAPIHandler({
    authorize: (request) =>
      request.headers.get('authorization') === `Bearer ${OWNER_TOKEN}` ? actors.owner : null,
    callAs: () => ownerCall,
    settle: (actor, holdID, verdict) => started.settle(actor, holdID, verdict),
    holds: () => started.holds(),
    history: (query) => started.history(query),
    actors: () => started.actors(),
    clock: systemClock,
    threadID: CONVERSATION_THREAD_ID,
    pollMs: 20,
  });

  return started;
}
