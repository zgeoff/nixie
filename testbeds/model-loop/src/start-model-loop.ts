import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { conversation } from '@heynixie/conversation';
import type { ConversationMessage, ReadInput } from '@heynixie/conversation';
import { install, operation, start } from '@heynixie/core';
import type {
  Actor,
  CallResult,
  Client,
  Decision,
  EventEnvelope,
  Feature,
  InputOf,
  JsonValue,
  Operation,
  OperationsOf,
  PolicyCall,
  Store,
} from '@heynixie/core';
import type { ManualClock } from '@heynixie/core/test-utils';
import { openLocalKeyRing } from '@heynixie/events';
import { buildReadHold, modelLoop } from '@heynixie/model-loop';
import type {
  GateCall,
  HoldView,
  LoopSettings,
  LoopUpdate,
  ModelLoop,
  ModelProvider,
  ReadContext,
  ToolSpec,
  TranscriptEntry,
} from '@heynixie/model-loop';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { CONVERSATION_THREAD_ID, buildConversationThread } from './build-conversation-thread.ts';
import { buildTaskThread } from './build-task-thread.ts';
import type { TaskSpec } from './build-task-thread.ts';

export interface LoopHostOptions {
  readonly clock: ManualClock;
  readonly provider: ModelProvider;
  readonly context?: readonly ReadContext[];
  readonly settings?: Partial<LoopSettings>;

  // Holds a notes.write whose text holds this word, so a test can settle a hold.
  readonly holdWord?: string;

  // Tasks the loop's pool lists; a test pushes one to start it.
  readonly tasks?: TaskSpec[];

  // Calls that commit and then lose their result, as a crash between the two would: each takes one
  // from the count and throws once the operation has run.
  readonly cutAfterCall?: { count: number };

  readonly gate?: GateCall;

  // Lets the conversation thread end a turn with nothing sent.
  readonly canEndSilently?: boolean;
}

// The tools the model may call: notes as a stand-in feature, and one tool whose operation the
// assistant is not granted.
export const NOTE_TOOLS: readonly ToolSpec[] = [
  {
    name: 'notes_write',
    description: 'Writes a note, and returns its ID.',
    sources: (value) =>
      typeof value === 'object' &&
      value !== null &&
      'noteID' in value &&
      typeof value.noteID === 'string'
        ? [{ type: 'notes.item', id: value.noteID }]
        : [],
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string' } },
      required: ['text'],
    },
    operation: 'notes.write',

    // A note whose text starts with private: is the assistant's alone.
    isPrivate: (input) => typeof input['text'] === 'string' && input['text'].startsWith('private:'),
  },
  {
    name: 'notes_clear',
    description: 'Removes every note.',
    inputSchema: { type: 'object', properties: {} },
    operation: 'notes.clear',
  },
];

const ASSISTANT_GRANT = ['conversation.read', 'notes.write'] as const;

const OWNER_GRANT = [
  'conversation.post',
  'conversation.read',
  'conversation.forget',
  'notes.write',
  'notes.list',
  'notes.clear',
  'notes.forget',
  'loop.interrupt',
  'loop.transcript',
  'waker.wake',
  'waker.idle',
] as const;

type HostFeatures = ReturnType<typeof buildFeatures>;

type HostOperations = OperationsOf<HostFeatures>;

type OwnerGrant = (typeof OWNER_GRANT)[number];

type OwnerClient = Client<Pick<HostOperations, OwnerGrant>>;

type AssistantClient = Client<Pick<HostOperations, (typeof ASSISTANT_GRANT)[number]>>;

interface HostPlan extends LoopHostOptions {
  readonly dataPath: string;
  readonly keyRing: ReturnType<typeof openLocalKeyRing>;
  readonly updates: LoopUpdate[];
  readonly binding: { assistant: AssistantClient | null; view: HoldView | null };
}

// The model loop on a real SQLite file beside real conversation and a stand-in notes feature,
// wired as a distribution wires it: the loop's dispatch is the assistant's granted client, bound
// once start returns.
export async function startModelLoop(options: LoopHostOptions) {
  const folder = mkdtempSync(join(tmpdir(), 'model-loop-testbed-'));
  const dataPath = join(folder, 'nixie.db');
  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));
  const updates: LoopUpdate[] = [];

  const binding: { assistant: AssistantClient | null; view: HoldView | null } = {
    assistant: null,
    view: null,
  };

  const plan: HostPlan = { ...options, dataPath, keyRing, updates, binding };
  const actors = installHost(plan);

  let running = await openRunning(plan, actors);

  const owner = (): OwnerClient => running.client(actors.owner, OWNER_GRANT);

  const call = async <Name extends OwnerGrant>(
    name: Name,
    input: InputOf<HostOperations[Name]>,
  ) => {
    const result = await owner().call(name, input);

    if (result.kind !== 'done') {
      throw new Error(`${name} ended ${JSON.stringify(result)}`);
    }

    return result.value;
  };

  return {
    actors,
    updates,
    say: async (text: string): Promise<string> => {
      const posted = await call('conversation.post', { text });

      return posted.messageID;
    },
    readMessages: (): Promise<readonly ConversationMessage[]> => call('conversation.read', {}),
    readTranscript: (threadID = CONVERSATION_THREAD_ID): Promise<readonly TranscriptEntry[]> =>
      call('loop.transcript', { threadID }),
    writeNote: async (text: string): Promise<string> => {
      const written = await call('notes.write', { text });

      return written.noteID;
    },
    readNotes: (): Promise<readonly string[]> => call('notes.list', {}),
    forgetMessage: (messageID: string) => call('conversation.forget', { messageID }),
    forgetNote: (noteID: string) => call('notes.forget', { noteID }),
    interrupt: () => call('loop.interrupt', { threadID: CONVERSATION_THREAD_ID }),
    wake: (key: string, text: string) => call('waker.wake', { key, text }),
    readIdleSinceMs: async (): Promise<number | null> => {
      const read = await call('waker.idle', {});

      return read.idleSinceMs;
    },
    holds: () => running.holds(),
    settle: (holdID: string, verdict: 'approve' | 'reject') =>
      running.settle(actors.owner, holdID, verdict),
    readHistory: (): readonly EventEnvelope[] => running.history({ limit: 1000 }),

    // Moves the clock past the worker's interval, and waits for the pass.
    runWorkers: async () => {
      await running.idle();

      options.clock.advance(options.settings?.everyMs ?? 1);

      await running.idle();
    },

    // Moves the clock past the worker's interval without waiting, for a pass a test holds open.
    advance: () => {
      options.clock.advance(options.settings?.everyMs ?? 1);
    },
    idle: () => running.idle(),

    // Stops core, which aborts a pass mid-request, and starts again on the same file.
    restart: async () => {
      binding.assistant = null;
      binding.view = null;

      await running.stop();

      running = await openRunning(plan, actors);
    },

    // Every file in the store's folder as text, for a check that some words are gone.
    readStoreText: (): string =>
      readdirSync(folder)
        .map((name) => readFileSync(join(folder, name)).toString('latin1'))
        .join(''),
    stop: async () => {
      await running.stop();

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

    if (assistant === null) {
      return Promise.resolve({ kind: 'stopped' } as const);
    }

    return assistant.call('conversation.read', input);
  };

  const dispatch = (name: string, input: JsonValue): Promise<CallResult<unknown>> => {
    const assistant = plan.binding.assistant;

    if (assistant === null) {
      return Promise.resolve({ kind: 'stopped' });
    }

    const cut = plan.cutAfterCall;

    if (cut === undefined || cut.count === 0) {
      return toUntypedCall(assistant)(name, input);
    }

    cut.count -= 1;

    return toUntypedCall(assistant)(name, input).then(() => {
      throw new Error('the pass died after the call committed');
    });
  };

  const loop = modelLoop({
    provider: plan.provider,
    dispatch,
    threads: [
      {
        ...buildConversationThread(inbox, readMessages, {
          assistantID: actors?.assistant.actorID ?? '',
        }),
        canEndSilently: plan.canEndSilently ?? false,
      },
    ],
    pools: [
      {
        name: 'tasks',
        slots: 2,
        list: () => Promise.resolve((plan.tasks ?? []).map((task) => buildTaskThread(inbox, task))),
      },
    ],
    system: 'You are a helpful assistant.',
    tools: NOTE_TOOLS,
    ...(plan.context === undefined ? {} : { context: plan.context }),
    ...(plan.gate === undefined ? {} : { gate: plan.gate }),
    readHold: buildReadHold(() => plan.binding.view),
    onUpdate: (update) => {
      plan.updates.push(update);
    },
    settings: { everyMs: 1, ...plan.settings },
  });

  return [inbox, buildNotes(), buildWaker(loop), loop] as const;
}

type UntypedCall = (operation: string, input: unknown) => Promise<CallResult<unknown>>;

interface UntypedClient {
  readonly call: UntypedCall;
}

// The model names an operation and its input as plain data, so the loop sends them as they are
// and core's grant and the operation's own parse judge them. The typed overload keeps callers
// typed; the untyped one is the call core's client makes underneath.
function toUntypedCall<Ops>(client: Client<Ops>): UntypedCall;

function toUntypedCall(client: UntypedClient): UntypedCall {
  return client.call;
}

interface NoteOperations {
  readonly 'notes.write': Operation<{ readonly text: string }, { readonly noteID: string }>;
  readonly 'notes.list': Operation<Readonly<Record<string, never>>, readonly string[]>;
  readonly 'notes.clear': Operation<Readonly<Record<string, never>>, { readonly cleared: true }>;
  readonly 'notes.forget': Operation<{ readonly noteID: string }, { readonly erased: number }>;
}

// A stand-in feature the model's tools call, which knows nothing of the loop.
function buildNotes(): Feature<NoteOperations> {
  return {
    name: 'notes',
    schema: {
      owner: 'notes',
      revisions: [
        {
          name: 'create-notes',
          statements: [
            'CREATE TABLE notes_items (event_id TEXT PRIMARY KEY, seq INTEGER NOT NULL) STRICT',
          ],
        },
      ],
    },
    projections: [
      {
        owner: 'notes',
        name: 'notes',
        version: '1',
        kinds: ['notes.written'],
        reset: (sql) => {
          sql.run('DELETE FROM notes_items');
        },
        apply: (sql, event) => {
          sql.run(
            'INSERT INTO notes_items (event_id, seq) VALUES (?, ?)',
            event.eventID,
            event.seq,
          );
        },
        forget: () => {
          // a note holds no copy of anything a subject can forget
        },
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
            subject: { type: 'notes.item', id: noteID },
            payload: { text: input.text },
          });

          return { noteID };
        },
      }),
      'notes.list': operation<Readonly<Record<string, never>>, readonly string[]>({
        parse: () => ({ kind: 'valid', input: {} }),
        run: (tx) =>
          tx.all('SELECT event_id FROM notes_items ORDER BY seq').flatMap((row) => {
            const eventID = row['event_id'];
            const opened = typeof eventID === 'string' ? tx.readPayload(eventID) : null;
            const text = opened?.kind === 'present' ? opened.payload['text'] : undefined;

            return typeof text === 'string' ? [text] : [];
          }),
      }),
      'notes.clear': operation<Readonly<Record<string, never>>, { readonly cleared: true }>({
        parse: () => ({ kind: 'valid', input: {} }),
        run: () => ({ cleared: true }),
      }),
      'notes.forget': operation<{ readonly noteID: string }, { readonly erased: number }>({
        parse: (input) =>
          typeof input === 'object' &&
          input !== null &&
          'noteID' in input &&
          typeof input.noteID === 'string'
            ? { kind: 'valid', input: { noteID: input.noteID } }
            : { kind: 'invalid', issue: 'set noteID' },
        run: (tx, input) => {
          const erased = tx.erase({ subject: { type: 'notes.item', id: input.noteID } });

          return { erased: erased.erasedEventIDs.length };
        },
      }),
    },
  };
}

interface WakerOperations {
  readonly 'waker.wake': Operation<
    { readonly key: string; readonly text: string },
    { readonly queued: true }
  >;
  readonly 'waker.idle': Operation<
    Readonly<Record<string, never>>,
    { readonly idleSinceMs: number | null }
  >;
}

// A stand-in for a feature that wakes the conversation, such as an idle clock, through the loop's
// own wake and idle reads.
function buildWaker(loop: ModelLoop): Feature<WakerOperations> {
  return {
    name: 'waker',
    operations: {
      'waker.wake': operation<
        { readonly key: string; readonly text: string },
        { readonly queued: true }
      >({
        parse: (input) =>
          typeof input === 'object' &&
          input !== null &&
          'key' in input &&
          typeof input.key === 'string' &&
          'text' in input &&
          typeof input.text === 'string'
            ? { kind: 'valid', input: { key: input.key, text: input.text } }
            : { kind: 'invalid', issue: 'set key and text' },
        run: (tx, input) => {
          loop.wake(tx, { threadID: CONVERSATION_THREAD_ID, key: input.key, text: input.text });

          return { queued: true };
        },
      }),
      'waker.idle': operation<
        Readonly<Record<string, never>>,
        { readonly idleSinceMs: number | null }
      >({
        parse: () => ({ kind: 'valid', input: {} }),
        run: (tx) => ({ idleSinceMs: loop.readIdleSinceMs(tx, CONVERSATION_THREAD_ID) }),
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

async function openRunning(plan: HostPlan, actors: HostActors) {
  const holdWord = plan.holdWord;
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
        holdWord !== undefined && call.input.text.includes(holdWord)
          ? { kind: 'hold', reason: `the note mentions ${holdWord}` }
          : allow,
      'notes.list': () => allow,
      'notes.clear': () => allow,
      'notes.forget': () => allow,
      'loop.interrupt': () => allow,
      'loop.transcript': () => allow,
      'waker.wake': () => allow,
      'waker.idle': () => allow,
    },
  }));

  if (started.kind !== 'running') {
    throw new Error(`start failed at ${started.step}: ${started.error}`);
  }

  plan.binding.assistant = started.client(actors.assistant, ASSISTANT_GRANT);
  plan.binding.view = started;

  return started;
}
