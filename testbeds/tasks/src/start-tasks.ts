import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { conversation } from '@heynixie/conversation';
import type { ConversationMessage, ReadInput } from '@heynixie/conversation';
import { install, operation, start } from '@heynixie/core';
import type {
  Actor,
  CallContext,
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
  Rule,
  Running,
  Store,
} from '@heynixie/core';
import type { ManualClock } from '@heynixie/core/test-utils';
import { openLocalKeyRing } from '@heynixie/events';
import { THREAD_SUBJECT_TYPE, modelLoop } from '@heynixie/model-loop';
import type { LoopSettings, ModelProvider, ToolSpec, TranscriptEntry } from '@heynixie/model-loop';
import { scheduling, timers } from '@heynixie/scheduling';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { TASK_SENDER, TASK_TOOL_SPECS, tasks, toThreadID } from '@heynixie/tasks';
import type { JobView, ScheduleTaskOutput, TaskView, Trigger } from '@heynixie/tasks';
import { CONVERSATION_THREAD_ID, buildConversationThread } from './build-conversation-thread.ts';

export interface TasksHostOptions {
  readonly clock: ManualClock;
  readonly provider: ModelProvider;
  readonly settings?: Partial<LoopSettings>;
  readonly slots?: number;

  // The zone of a schedule whose zone is owner. Australia/Sydney when left out.
  readonly ownerZone?: string;

  // The rule for notes.write. Allows every call when left out.
  readonly notesWriteRule?: Rule<{ readonly text: string }>;
  readonly hopLimit?: number;

  // Turns the idle clock on for the conversation, which may then end a turn silently.
  readonly wakeAfterMs?: number;
}

// The tools a task may hold: notes, a stand-in feature that knows nothing of tasks.
const NOTE_TOOLS: readonly ToolSpec[] = [
  {
    name: 'notes_write',
    description: 'Writes a note, and returns its ID.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] },
    operation: 'notes.write',
  },
  {
    name: 'notes_list',
    description: 'Lists every note.',
    inputSchema: { type: 'object', properties: {} },
    operation: 'notes.list',
  },
];

const ASSISTANT_GRANT = [
  'conversation.read',
  'notes.write',
  'notes.list',
  'tasks.start',
  'tasks.list',
  'tasks.stop',
  'tasks.runnable',
  'tasks.inbox',
  'tasks.schedule',
  'tasks.jobs',
  'tasks.unschedule',
  'tasks.message',
  'tasks.send',
] as const;

const OWNER_GRANT = [
  'conversation.post',
  'conversation.read',
  'conversation.forget',
  'notes.list',
  'tasks.list',
  'tasks.stop',
  'tasks.forget',
  'tasks.schedule',
  'tasks.jobs',
  'tasks.unschedule',
  'tasks.forget-job',
  'loop.transcript',
] as const;

interface JobTask {
  readonly name: string;
  readonly brief: string;
}

type HostFeatures = ReturnType<typeof buildFeatures>;

type HostOperations = OperationsOf<HostFeatures>;

type OwnerGrant = (typeof OWNER_GRANT)[number];

type UntypedCall = (operation: string, input: unknown) => Promise<CallResult<unknown>>;

interface HostPlan extends TasksHostOptions {
  readonly dataPath: string;
  readonly keyRing: ReturnType<typeof openLocalKeyRing>;
  readonly binding: { running: Running<HostOperations> | null; assistant: Actor | null };
}

// Tasks, the model loop and the conversation on a real SQLite file, wired as a distribution wires
// them: each task's dispatch is a client of the assistant that holds only the task's operations,
// and never more than the assistant's own grant.
export async function startTasks(options: TasksHostOptions) {
  const folder = mkdtempSync(join(tmpdir(), 'tasks-testbed-'));
  const dataPath = join(folder, 'nixie.db');
  const keyRing = openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32)));
  const binding: HostPlan['binding'] = { running: null, assistant: null };
  const plan: HostPlan = { ...options, dataPath, keyRing, binding };
  const actors = installHost(plan);

  let running = await openRunning(plan, actors);

  const call = async <Name extends OwnerGrant>(
    name: Name,
    input: InputOf<HostOperations[Name]>,
  ) => {
    const result = await running.client(actors.owner, OWNER_GRANT).call(name, input);

    if (result.kind !== 'done') {
      throw new Error(`${name} ended ${JSON.stringify(result)}`);
    }

    return result.value;
  };

  return {
    actors,
    say: async (text: string): Promise<string> => {
      const posted = await call('conversation.post', { text });

      return posted.messageID;
    },
    readMessages: (): Promise<readonly ConversationMessage[]> => call('conversation.read', {}),
    readTasks: (): Promise<readonly TaskView[]> => call('tasks.list', { include: 'all' }),
    scheduleTask: (task: JobTask, trigger: Trigger): Promise<ScheduleTaskOutput> =>
      call('tasks.schedule', { ...task, ...trigger }),
    readJobs: (): Promise<readonly JobView[]> => call('tasks.jobs', { include: 'all' }),
    unscheduleJob: (jobID: string) => call('tasks.unschedule', { jobID }),
    forgetJob: (jobID: string) => call('tasks.forget-job', { jobID }),
    readTaskTranscript: (taskID: string): Promise<readonly TranscriptEntry[]> =>
      call('loop.transcript', { threadID: toThreadID(taskID) }),
    readNotes: (): Promise<readonly string[]> => call('notes.list', {}),
    readHolds: () => running.holds(),
    stopTask: (taskID: string) => call('tasks.stop', { taskID }),
    forgetTask: (taskID: string) => call('tasks.forget', { taskID }),
    readHistory: (): readonly EventEnvelope[] => running.history({ limit: 1000 }),

    // Moves the clock past each worker's interval, or by the given time, and waits for the passes.
    runWorkers: async (byMs = 1) => {
      await running.idle();

      options.clock.advance(byMs);

      await running.idle();
    },

    // Moves the clock past the cleanup worker's interval, and waits for its pass.
    runCleanup: async () => {
      await running.idle();

      options.clock.advance(60_000);

      await running.idle();
    },

    // Moves the clock without waiting, for a pass a test holds open.
    advance: (byMs = 1) => {
      options.clock.advance(byMs);
    },
    idle: () => running.idle(),

    // Stops core, which aborts a pass mid-request, and starts again on the same file.
    restart: async () => {
      binding.running = null;

      await running.stop();

      running = await openRunning(plan, actors);
    },

    // Stops core, marks the tasks projection stale as a version bump does, and starts again, so
    // the start rebuilds the tasks rows from the log.
    restartWithRebuild: async () => {
      binding.running = null;

      await running.stop();

      const store = openStore(plan.dataPath);

      store.transaction((sql) => {
        sql.run("UPDATE events_projections SET stale = 1 WHERE owner = 'tasks'");
      });

      store.close();

      running = await openRunning(plan, actors);
    },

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

  const dispatchFor =
    (operations: readonly string[], context: CallContext = {}) =>
    (name: string, input: JsonValue): Promise<CallResult<unknown>> => {
      const host = plan.binding.running;
      const assistant = plan.binding.assistant;

      if (host === null || assistant === null) {
        return Promise.resolve({ kind: 'stopped' });
      }

      const grant = ASSISTANT_GRANT.filter((granted) => operations.includes(granted));

      return toUntypedCall(host.client(assistant, grant, context))(name, input);
    };

  const readMessages = (input: ReadInput) => {
    const host = plan.binding.running;
    const assistant = plan.binding.assistant;

    if (host === null || assistant === null) {
      return Promise.resolve({ kind: 'stopped' } as const);
    }

    return host.client(assistant, ['conversation.read']).call('conversation.read', input);
  };

  const delegating = tasks({
    dispatchFor,
    deliver: inbox.receiveFrom(TASK_SENDER),
    eraseTranscript: (tx, threadID) => {
      tx.erase({ subject: { type: THREAD_SUBJECT_TYPE, id: threadID } });
    },
    tools: NOTE_TOOLS,
    system: (task) => `You are the task "${task.name}".`,
    timers,
    ownerZone: plan.ownerZone ?? 'Australia/Sydney',
    readLastOwnerMessageAtMs: (tx) => inbox.readLastMessageAtMs(tx, actors?.owner.actorID ?? ''),
    ...(plan.slots === undefined ? {} : { slots: plan.slots }),
    ...(plan.hopLimit === undefined ? {} : { hopLimit: plan.hopLimit }),
    cleanupEveryMs: 60_000,
    ...(plan.wakeAfterMs === undefined
      ? {}
      : {
          idleClock: {
            threadID: CONVERSATION_THREAD_ID,
            wakeAfterMs: plan.wakeAfterMs,
            readIdleSinceMs: (tx, threadID) => loop.readIdleSinceMs(tx, threadID),
            wake: (tx, item) => {
              loop.wake(tx, item);
            },
          },
        }),
  });

  const timing = scheduling({ handlers: { tasks: delegating.onDue }, everyMs: 1 });

  const loop = modelLoop({
    provider: plan.provider,
    dispatch: dispatchFor(ASSISTANT_GRANT),
    threads: [
      {
        ...buildConversationThread(inbox, readMessages, {
          assistantID: actors?.assistant.actorID ?? '',
        }),
        canEndSilently: plan.wakeAfterMs !== undefined,
      },
    ],
    pools: [delegating.pool],
    system: 'You are a helpful assistant.',
    tools: [...TASK_TOOL_SPECS, ...NOTE_TOOLS],
    settings: { everyMs: 1, retryDelayMs: 1, ...plan.settings },
  });

  return [inbox, buildNotes(), delegating, timing, loop] as const;
}

interface UntypedClient {
  readonly call: UntypedCall;
}

// The model names an operation and its input as plain data, so the loop sends them as they are
// and core's grant and the operation's own parse judge them.
function toUntypedCall<Ops>(client: Client<Ops>): UntypedCall;

function toUntypedCall(client: UntypedClient): UntypedCall {
  return client.call;
}

type NoInput = Readonly<Record<string, never>>;

interface NoteOperations {
  readonly 'notes.write': Operation<{ readonly text: string }, { readonly noteID: string }>;
  readonly 'notes.list': Operation<NoInput, readonly string[]>;
}

// A stand-in feature the tasks' tools call, which knows nothing of tasks.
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
            subject: { type: 'note', id: noteID },
            payload: { text: input.text },
          });

          return { noteID };
        },
      }),
      'notes.list': operation<NoInput, readonly string[]>({
        parse: () => ({ kind: 'valid', input: {} }),
        run: (tx) =>
          tx.all('SELECT event_id FROM notes_items ORDER BY seq').flatMap((row) => {
            const eventID = row['event_id'];
            const opened = typeof eventID === 'string' ? tx.readPayload(eventID) : null;
            const text = opened?.kind === 'present' ? opened.payload['text'] : undefined;

            return typeof text === 'string' ? [text] : [];
          }),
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
  const started = await start(async (scope) => ({
    store: await scope.open('store', () => openStore(plan.dataPath)),
    keyRing: plan.keyRing,
    clock: plan.clock,
    features: buildFeatures(plan, actors),
    policy: {
      'conversation.post': allow,
      'conversation.read': allow,
      'conversation.forget': allow,
      'notes.write': plan.notesWriteRule ?? allow,
      'notes.list': allow,
      'tasks.start': allow,
      'tasks.list': allow,
      'tasks.stop': allow,
      'tasks.forget': allow,
      'tasks.runnable': allow,
      'tasks.inbox': allow,
      'tasks.schedule': allow,
      'tasks.jobs': allow,
      'tasks.unschedule': allow,
      'tasks.forget-job': allow,
      'tasks.message': allow,
      'tasks.send': allowOwnTask,
      'loop.interrupt': allow,
      'loop.transcript': allow,
    },
  }));

  if (started.kind !== 'running') {
    throw new Error(`start failed at ${started.step}: ${started.error}`);
  }

  plan.binding.running = started;
  plan.binding.assistant = actors.assistant;

  return started;
}

function allow(): Decision {
  return { kind: 'allow' };
}

// A task speaks only as itself.
function allowOwnTask(call: PolicyCall<{ readonly from: string }>): Decision {
  return call.context.taskID === call.input.from
    ? { kind: 'allow' }
    : { kind: 'deny', reason: 'a task sends only as itself' };
}
