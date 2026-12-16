import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { conversation } from '@heynixie/conversation';
import type { ConversationMessage, ReadInput } from '@heynixie/conversation';
import { install, start } from '@heynixie/core';
import type {
  Actor,
  CallResult,
  Client,
  InputOf,
  JsonValue,
  OperationsOf,
  Store,
  Verdict,
} from '@heynixie/core';
import type { ManualClock } from '@heynixie/core/test-utils';
import { openLocalKeyRing } from '@heynixie/events';
import { DEFAULT_OWNER_NAME, readDefinitions, renderPrompt } from '@heynixie/instructions';
import type { Definitions } from '@heynixie/instructions';
import { MEMORY_TOOL_SPECS, memory, memoryContext } from '@heynixie/memory';
import { modelLoop } from '@heynixie/model-loop';
import type { LoopSettings, ModelProvider, TranscriptEntry } from '@heynixie/model-loop';
import { NOTEBOOK_TOOL_SPECS, notebook } from '@heynixie/notebook';
import { REMINDER_TOOL_SPECS, reminders } from '@heynixie/reminders';
import { scheduling, timers } from '@heynixie/scheduling';
import { SKILLS_TOOL_SPECS, readSkills, skills, skillsContext, skillsGate } from '@heynixie/skills';
import type { Skill } from '@heynixie/skills';
import { openKeywordIndex, openSqliteStore } from '@heynixie/store-sqlite';
import { TIME_TOOL_SPECS, time } from '@heynixie/time';
import { readOptionalText } from '@zgeoff/std';
import { CONVERSATION_THREAD_ID, buildConversationThread } from './build-conversation-thread.ts';

export interface InstructionsHostOptions {
  readonly clock: ManualClock;
  readonly provider: ModelProvider;

  // The owner's definitions folder, as file paths and their text, written to a temp folder.
  readonly definitions: Readonly<Record<string, string>>;
  readonly ownerName?: string;
  readonly settings?: Partial<LoopSettings>;

  // The model's context window in tokens; the skill catalog gets 2% of it.
  readonly contextWindow?: number;
}

const ASSISTANT_GRANT = [
  'conversation.read',
  'memory.remember',
  'memory.edit',
  'memory.recall',
  'memory.retire',
  'memory.restore',
  'memory.pin',
  'memory.context',
  'reminders.set',
  'reminders.list',
  'reminders.reschedule',
  'reminders.cancel',
  'notebook.write',
  'notebook.edit',
  'notebook.read',
  'notebook.list',
  'notebook.find',
  'notebook.link',
  'notebook.retire',
  'notebook.forget',
  'time.now',
  'skills.read',
  'skills.list',
  'skills.write',
  'skills.edit',
  'skills.retire',
] as const;

const OWNER_GRANT = [
  'conversation.post',
  'conversation.read',
  'reminders.list',
  'reminders.forget',
  'notebook.list',
  'loop.transcript',
] as const;

type HostFeatures = ReturnType<typeof buildFeatures>;

type HostOperations = OperationsOf<HostFeatures>;

type OwnerGrant = (typeof OWNER_GRANT)[number];

type AssistantClient = Client<Pick<HostOperations, (typeof ASSISTANT_GRANT)[number]>>;

interface HostPlan extends InstructionsHostOptions {
  readonly skills: readonly Skill[];
  readonly dataPath: string;
  readonly keyRing: ReturnType<typeof openLocalKeyRing>;
  readonly system: string;
  readonly binding: { assistant: AssistantClient | null };
}

// The model loop with memory, reminders and the notebook on a real SQLite file, its system prompt
// rendered from an owner's definitions folder on disk, wired as a distribution would wire it.
export async function startInstructions(options: InstructionsHostOptions) {
  const folder = mkdtempSync(join(tmpdir(), 'instructions-testbed-'));
  const definitionsPath = join(folder, 'definitions');

  for (const [path, text] of Object.entries(options.definitions)) {
    mkdirSync(dirname(join(definitionsPath, path)), { recursive: true });
    writeFileSync(join(definitionsPath, path), text);
  }

  const definitions = await readFolder(definitionsPath);
  const skillsRead = await readSkillsFolder(definitionsPath);

  const system = renderPrompt(
    'session',
    {
      persona: definitions.persona,
      owner: { name: options.ownerName ?? DEFAULT_OWNER_NAME },
      places: { memory: true, reminders: true, skills: false, notebook: true, tasks: false },
    },
    definitions.prompts,
  );

  let plan: HostPlan = {
    ...options,
    skills: skillsRead.skills,
    dataPath: join(folder, 'nixie.db'),
    keyRing: openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32))),
    system,
    binding: { assistant: null },
  };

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
    warnings: [...definitions.warnings, ...skillsRead.warnings],
    say: async (text: string): Promise<string> => {
      const posted = await call('conversation.post', { text });

      return posted.messageID;
    },
    readMessages: (): Promise<readonly ConversationMessage[]> => call('conversation.read', {}),
    readTranscript: (): Promise<readonly TranscriptEntry[]> =>
      call('loop.transcript', { threadID: CONVERSATION_THREAD_ID }),
    listReminders: () => call('reminders.list', {}),
    forgetReminder: (reminderID: string) => call('reminders.forget', { reminderID }),
    listNotes: () => call('notebook.list', {}),
    listHolds: () => running.holds(),

    settle: (holdID: string, verdict: Verdict) => running.settle(actors.owner, holdID, verdict),

    // Stops the host, writes each changed definitions file, and starts it again on the same store,
    // reading the folder again, as a restart of the process would.
    restart: async (changed: Readonly<Record<string, string>> = {}) => {
      await running.stop();

      for (const [path, text] of Object.entries(changed)) {
        mkdirSync(dirname(join(definitionsPath, path)), { recursive: true });
        writeFileSync(join(definitionsPath, path), text);
      }

      const reread = await readSkillsFolder(definitionsPath);

      plan = { ...plan, skills: reread.skills };

      running = await openRunning(plan, actors);
    },

    // Moves the clock past the worker's interval, and waits for the pass.
    runWorkers: async () => {
      await running.idle();

      options.clock.advance(1);

      await running.idle();
    },
    stop: async () => {
      await running.stop();

      rmSync(folder, { recursive: true, force: true });
    },
  };
}

async function readFolder(definitionsPath: string): Promise<Definitions> {
  const read = await readDefinitions((path) => readOptionalText(join(definitionsPath, path)));

  if (read.kind === 'refused') {
    throw new Error(`the definitions were refused: ${JSON.stringify(read.problems)}`);
  }

  return read.definitions;
}

const TOOL_SPECS = [
  ...MEMORY_TOOL_SPECS,
  ...REMINDER_TOOL_SPECS,
  ...NOTEBOOK_TOOL_SPECS,
  ...TIME_TOOL_SPECS,
  ...SKILLS_TOOL_SPECS,
];

async function readSkillsFolder(definitionsPath: string) {
  const read = await readSkills(
    {
      listSkillFiles: async () => {
        const entries = await readdir(join(definitionsPath, 'skills'), {
          recursive: true,
          withFileTypes: true,
        }).catch(() => []);

        return entries
          .filter((entry) => entry.isFile())
          .map((entry) => relative(definitionsPath, join(entry.parentPath, entry.name)));
      },
      read: async (path) => {
        const bytes = await readFile(join(definitionsPath, path)).catch(() => null);

        return bytes === null ? undefined : new Uint8Array(bytes);
      },
    },
    { tools: TOOL_SPECS.map((spec) => spec.name) },
  );

  if (read.kind === 'refused') {
    throw new Error(`the skills were refused: ${JSON.stringify(read.problems)}`);
  }

  return read;
}

interface HostActors {
  readonly owner: Actor;
  readonly assistant: Actor;
}

function buildFeatures(plan: HostPlan, actors: HostActors | null) {
  const inbox = conversation();
  const reminding = reminders({ timers, deliver: inbox.receiveFrom('reminders') });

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

    return toUntypedCall(assistant)(name, input);
  };

  const recall = memoryContext({
    callContext: (input) => {
      const assistant = plan.binding.assistant;

      if (assistant === null) {
        return Promise.resolve({ kind: 'stopped' } as const);
      }

      return assistant.call('memory.context', input);
    },
  });

  const listSkills = () => {
    const assistant = plan.binding.assistant;

    if (assistant === null) {
      return Promise.resolve({ kind: 'stopped' } as const);
    }

    return assistant.call('skills.list', {});
  };

  const loop = modelLoop({
    provider: plan.provider,
    dispatch,
    threads: [
      buildConversationThread(inbox, readMessages, {
        assistantID: actors?.assistant.actorID ?? '',
      }),
    ],
    system: plan.system,
    tools: TOOL_SPECS,
    context: [
      recall,
      skillsContext({
        callList: listSkills,
        conversationThreadID: CONVERSATION_THREAD_ID,
        contextWindow: plan.contextWindow ?? 200_000,
      }),
    ],
    gate: skillsGate({ callList: listSkills, conversationThreadID: CONVERSATION_THREAD_ID }),
    settings: { everyMs: 1, retryDelayMs: 1, ...plan.settings },
  });

  return [
    inbox,
    memory({ keywordIndex: openKeywordIndex() }),
    reminding,
    scheduling({ handlers: { reminders: reminding.onDue }, everyMs: 1 }),
    notebook(),
    time({ ownerZone: 'Europe/London' }),
    skills({ skills: plan.skills, tools: TOOL_SPECS.map((spec) => spec.name) }),
    loop,
  ] as const;
}

type UntypedCall = (operation: string, input: unknown) => Promise<CallResult<unknown>>;

interface UntypedClient {
  readonly call: UntypedCall;
}

// The model names an operation and its input as plain data, so the loop sends them as they are
// and core's grant and the operation's own parse judge them.
function toUntypedCall<Ops>(client: Client<Ops>): UntypedCall;

function toUntypedCall(client: UntypedClient): UntypedCall {
  return client.call;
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
      'memory.remember': allow,
      'memory.edit': allow,
      'memory.recall': allow,
      'memory.retire': allow,
      'memory.restore': allow,
      'memory.pin': allow,
      'memory.forget': allow,
      'memory.context': allow,
      'reminders.set': allow,
      'reminders.list': allow,
      'reminders.reschedule': allow,
      'reminders.cancel': allow,
      'reminders.forget': allow,
      'notebook.write': allow,
      'notebook.edit': allow,
      'notebook.read': allow,
      'notebook.list': allow,
      'notebook.find': allow,
      'notebook.versions': allow,
      'notebook.link': allow,
      'notebook.retire': allow,
      'notebook.forget': allow,
      'time.now': allow,
      'skills.read': allow,
      'skills.list': allow,
      'skills.write': holdForOwner,
      'skills.edit': holdForOwner,
      'skills.retire': allow,
      'loop.interrupt': allow,
      'loop.transcript': allow,
    },
  }));

  if (started.kind !== 'running') {
    throw new Error(`start failed at ${started.step}: ${started.error}`);
  }

  plan.binding.assistant = started.client(actors.assistant, ASSISTANT_GRANT);

  return started;
}

function allow() {
  return { kind: 'allow' } as const;
}

// v1 asked the owner to approve each skill the assistant wrote or edited, and let it retire one it
// wrote without asking.
function holdForOwner() {
  return { kind: 'hold', reason: 'the owner approves each skill you write' } as const;
}
