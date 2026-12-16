import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { APIHandler, APIPorts } from '@heynixie/api';
import { createAPIHandler } from '@heynixie/api';
import { code } from '@heynixie/code';
import type { ContractClient } from '@heynixie/contract';
import { buildRPCLink, clientHeaderName } from '@heynixie/contract';
import { conversation } from '@heynixie/conversation';
import type { ReadInput } from '@heynixie/conversation';
import { install, operation, start, systemClock } from '@heynixie/core';
import type {
  Actor,
  CallCard,
  CallContext,
  CallResult,
  Client,
  Decision,
  Feature,
  Hold,
  JsonValue,
  Operation,
  OperationsOf,
  PolicyCall,
  Store,
} from '@heynixie/core';
import type { ManualClock } from '@heynixie/core/test-utils';
import { devices } from '@heynixie/devices';
import { openLocalKeyRing } from '@heynixie/events';
import { memory } from '@heynixie/memory';
import { modelLoop } from '@heynixie/model-loop';
import type { ModelProvider, ToolSpec } from '@heynixie/model-loop';
import type { FileSpec, SandboxAdapter } from '@heynixie/sandbox';
import { buildStubSandboxes } from '@heynixie/sandbox/test-utils';
import { openKeywordIndex, openSqliteStore } from '@heynixie/store-sqlite';
import { createORPCClient } from '@orpc/client';
import { isRecord } from '@zgeoff/std';
import { CONVERSATION_THREAD_ID, buildConversationThread } from './build-conversation-thread.ts';

export interface APIHostOptions {
  readonly clock: ManualClock;
  readonly provider: ModelProvider;

  // A notes.write whose text holds this word waits for the owner.
  readonly holdWord: string;

  // Replaces the note card, such as with one that finds nixie stopping.
  readonly presentHold?: APIPorts['presentHold'];
}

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

type UntypedCall = (operation: string, input: unknown) => Promise<CallResult<unknown>>;

// The files the stub sandbox's next code run writes to out/, as a program would.
interface CodeOut {
  files: readonly FileSpec[];
}

interface HostPlan extends APIHostOptions {
  readonly dataPath: string;
  readonly sandboxes: SandboxAdapter;
  readonly codeOut: CodeOut;
  readonly keyRing: ReturnType<typeof openLocalKeyRing>;
  readonly binding: Binding;
  readonly api: { current: APIHandler | null };
  readonly owner: { call: UntypedCall | null };
}

// conversation, the model loop, memory and a stand-in notes feature on a real SQLite file, with the API
// wired as a distribution wires it: every call through the owner's granted client, and the loop's
// updates into the API. The test client sends each request to the handler with no socket.
export async function startAPIHost(options: APIHostOptions) {
  const sendRequest = (request: Request): Promise<Response> => {
    const api = plan.api.current;

    return api === null
      ? Promise.resolve(new Response('stopped', { status: 503 }))
      : api.answerRequest(request);
  };

  const folder = mkdtempSync(join(tmpdir(), 'api-testbed-'));
  const dataPath = join(folder, 'nixie.db');
  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));
  const codeOut: CodeOut = { files: [] };

  const plan: HostPlan = {
    ...options,
    dataPath,
    sandboxes: buildCodeSandboxes(codeOut),
    codeOut,
    keyRing,
    binding: { assistant: null },
    api: { current: null },
    owner: { call: null },
  };

  const actors = installHost(plan);

  let host = await openHost(plan, actors);

  // The test device signs in as a fresh install's first device does: from the operator's first
  // code, through the API. Nothing here listens on a network.
  const token = await enrolFirstDevice(plan, sendRequest);

  return {
    actors,
    token,
    client: buildClient(sendRequest, {
      [clientHeaderName]: 'test',
      authorization: `Bearer ${token}`,
    }),
    signedOut: buildClient(sendRequest, { [clientHeaderName]: 'test' }),
    sendRequest,

    // Calls an operation as the owner directly, to set up what a test then reads through the API.
    callAsOwner: (name: string, input: unknown): Promise<CallResult<unknown>> =>
      plan.owner.call === null
        ? Promise.resolve({ kind: 'stopped' })
        : plan.owner.call(name, input),
    history: () => host.history({ limit: 1000 }),

    // Remembers or edits an item as the assistant, so the owner gets a notice of the change.
    rememberAsAssistant: (text: string) =>
      host.client(actors.assistant, ['memory.remember']).call('memory.remember', {
        text,
        subject: 'owner',
        eventIDs: [],
        gist: '',
        topic: '',
        triggers: [],
        untilMs: null,
        isPinned: false,
      }),
    editAsAssistant: (item: string, version: number, text: string) =>
      host.client(actors.assistant, ['memory.edit']).call('memory.edit', { item, version, text }),

    // Runs a program as the assistant that writes one file to out/, and sends that file to the
    // conversation with a caption, as the model's code tools do.
    sendCodeFile: async (path: string, content: Uint8Array<ArrayBuffer>, caption: string) => {
      plan.codeOut.files = [{ path, content }];

      const assistant = host.client(actors.assistant, ['code.run', 'code.send-file']);

      const ran = await assistant.call('code.run', { language: 'bash', program: 'true' });

      if (ran.kind !== 'done' || ran.value.kind !== 'ran' || ran.value.files[0] === undefined) {
        throw new Error(`the code run wrote no file: ${JSON.stringify(ran)}`);
      }

      const fileID = ran.value.files[0].file;

      const sent = await assistant.call('code.send-file', {
        file: fileID,
        ...(caption === '' ? {} : { caption }),
      });

      if (sent.kind !== 'done' || sent.value.kind !== 'sent') {
        throw new Error(`the file was not sent: ${JSON.stringify(sent)}`);
      }

      return { file: fileID, run: sent.value.run };
    },

    // Writes a note as the assistant from inside a task's job, with the context a task's client
    // carries, so a hold records the task and job that asked.
    writeNoteForTask: (context: CallContext, text: string) =>
      host.client(actors.assistant, ['notes.write'], context).call('notes.write', { text }),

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
      plan.owner.call = null;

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

  return [
    inbox,
    buildNotes(),
    loop,
    memory({ keywordIndex: openKeywordIndex() }),
    devices(),
    code({
      sandboxes: plan.sandboxes,
      image: 'api-testbed-code',
      clock: plan.clock,
      receiveFile: inbox.receiveFrom('code'),
    }),
  ] as const;
}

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

// A sandbox with no runtime, whose program writes the planned files to out/, so a code run and its
// file sends go through the code feature as they would in a real sandbox.
function buildCodeSandboxes(codeOut: CodeOut): SandboxAdapter {
  const stub = buildStubSandboxes({
    exec: (command) => {
      const listing = command.argv[0] === 'find' ? describeOut(codeOut.files) : new Uint8Array(0);

      return Promise.resolve({
        code: 0,
        signal: null,
        stdout: { bytes: listing, totalBytes: listing.byteLength, isCut: false },
        stderr: { bytes: new Uint8Array(0), totalBytes: 0, isCut: false },
        durationMs: 1,
      });
    },
    copyOut: (paths) =>
      Promise.resolve(codeOut.files.filter((file) => paths.includes(`/work/out/${file.path}`))),
  });

  return stub.adapter;
}

// find's listing: each file's size and path under out/, ended by a NUL.
function describeOut(files: readonly FileSpec[]): Uint8Array<ArrayBuffer> {
  const listing = files.map((file) => `${String(file.content.byteLength)} ${file.path}\0`).join('');

  return new TextEncoder().encode(listing);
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
  'memory.remember',
  'memory.recall',
  'memory.retire',
  'memory.restore',
  'memory.pin',
  'memory.forget',
  'memory.notices',
  'memory.undo',
  'devices.issue-first-code',
  'devices.issue-code',
  'devices.enrol',
  'devices.check',
  'devices.list',
  'devices.revoke',
  'devices.sign-out',
  'code.read-file',
  'code.forget',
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
      'memory.remember': () => allow,
      'memory.edit': () => allow,
      'memory.retire': () => allow,
      'memory.restore': () => allow,
      'memory.pin': () => allow,
      'memory.forget': () => allow,
      'memory.notices': () => allow,
      'memory.undo': () => allow,
      'memory.recall': () => allow,
      'devices.issue-first-code': () => allow,
      'devices.issue-code': () => allow,
      'devices.enrol': () => allow,
      'devices.check': () => allow,
      'devices.list': () => allow,
      'devices.revoke': () => allow,
      'devices.sign-out': () => allow,
      'code.run': () => allow,
      'code.read-file': () => allow,
      'code.send-file': () => allow,
      'code.forget': () => allow,
    },
  }));

  if (started.kind !== 'running') {
    throw new Error(`start failed at ${started.step}: ${started.error}`);
  }

  plan.binding.assistant = started.client(actors.assistant, ASSISTANT_GRANT);

  const ownerCall = toUntypedCall(started.client(actors.owner, OWNER_GRANT));

  plan.owner.call = ownerCall;

  plan.api.current = createAPIHandler({
    owner: actors.owner,
    callAs: () => ownerCall,
    settle: (actor, holdID, verdict) => started.settle(actor, holdID, verdict),
    holds: () => started.holds(),
    presentHold:
      plan.presentHold ??
      ((hold) => Promise.resolve({ kind: 'card', card: presentNoteCall(hold) })),
    history: (query) => started.history(query),
    actors: () => started.actors(),
    clock: systemClock,
    threadID: CONVERSATION_THREAD_ID,
    pollMs: 20,
  });

  return started;
}

// A stand-in card that puts a held note's whole text on it, so a test can see the API cut it.
function presentNoteCall(hold: Hold): CallCard | null {
  const input = hold.input;

  if (hold.operation !== 'notes.write' || !isRecord(input) || typeof input['text'] !== 'string') {
    return null;
  }

  return {
    sentence: 'Write a note',
    fields: [{ label: 'Text', value: input['text'] }],
    approveLabel: 'Write note',
    drawnFrom: '',
  };
}

type SendRequest = (request: Request) => Promise<Response>;

async function enrolFirstDevice(plan: HostPlan, sendRequest: SendRequest): Promise<string> {
  const issued = await plan.owner.call?.('devices.issue-first-code', {});

  const value: unknown = issued?.kind === 'done' ? issued.value : null;

  if (!isRecord(value) || typeof value['code'] !== 'string') {
    throw new Error(`devices.issue-first-code ended ${JSON.stringify(issued)}`);
  }

  const enrolled = await buildClient(sendRequest, { [clientHeaderName]: 'test' }).sessions.enrol({
    clientActionID: crypto.randomUUID(),
    code: value['code'],
    deviceName: 'Test laptop',
    tokenDelivery: 'bearer',
  });

  if (enrolled.token === undefined) {
    throw new Error('the enrolment gave no bearer token');
  }

  return enrolled.token;
}

function buildClient(sendRequest: SendRequest, headers: Record<string, string>): ContractClient {
  return createORPCClient<ContractClient>(
    buildRPCLink({
      baseURL: 'http://nixie.test',
      headers,
      fetch: (url, init) => sendRequest(new Request(url, init)),
    }),
  );
}
