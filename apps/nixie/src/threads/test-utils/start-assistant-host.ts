import { agent, createModelWords } from '@heynixie/agent';
import type { AgentService, ContextSource, Outage } from '@heynixie/agent';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { createConversation } from '@heynixie/conversation';
import { EVENTS_OWNER } from '@heynixie/events';
import { seedDamagedClear, seedStaleProjections } from '@heynixie/events/test-utils';
import { createOutsideStorage, createShed, encodeTestPicture } from '@heynixie/files/test-utils';
import type { Actor, OperationsOf, Policy, SubjectRef } from '@heynixie/kernel';
import {
  buildMarket,
  listAllReach,
  startTestHost,
  waitForQuiet,
} from '@heynixie/kernel/test-utils';
import { createRules, renderHeld } from '@heynixie/rules';
import type { Grant } from '@heynixie/rules';
import { search } from '@heynixie/search';
import { buildFakeEncoderSession, buildFakeKeywordIndex } from '@heynixie/search/test-utils';
import { createTasks } from '@heynixie/tasks';
import type { NamedModel, TaskAccount } from '@heynixie/tasks';
import { threads } from '@heynixie/threads';
import type { PastedSpan, Recent } from '@heynixie/threads';
import { buildChores, buildPost, buildYard } from '@heynixie/threads/test-utils';
import { TIME_OPERATIONS, createTime } from '@heynixie/time';
import { timers } from '@heynixie/timers';
import { createToolSurface } from '@heynixie/tool-surface';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { buildNixieFiles } from '../../files/build-nixie-files.ts';
import { TOOL_WORDING } from '../../loop/tool-wording.ts';
import { buildNixieConsent } from '../../start/build-nixie-consent.ts';
import { RESULTS_KEPT_MS, TASK_SETTING_TOOLS } from '../../start/constants.ts';
import type { Actors } from '../../start/types.ts';
import { buildDevices } from './build-devices.ts';
import { buildScriptedModel } from './build-scripted-model.ts';
import { COLUMNS, TRIGGERS, WORK } from './constants.ts';
import { listTestTaskTools } from './list-test-task-tools.ts';
import { pickLastInput } from './pick-last-input.ts';

const USER: Actor = { id: 'user', label: 'User' };
const ASSISTANT: Actor = { id: 'assistant', label: 'Assistant' };

interface ProposalFilter {
  readonly by?: 'me' | 'others';
  readonly tool?: string;
}

const ACTORS: Actors = {
  owner: USER,
  assistant: ASSISTANT,
  host: { id: 'host', label: 'Host' },
  'sign-in': { id: 'sign-in', label: 'Sign-in' },
  reader: { id: 'reader', label: 'Reader' },
  screen: { id: 'screen', label: 'Screen' },
};

const TRANSCRIPT = z.array(z.looseObject({ text: z.string().nullable() }));
const ZONE = 'Europe/London';

// A Tuesday, when London's clocks read UTC.
const START_MS = Date.parse('2027-03-02T18:00:00Z');

export interface AssistantHostOptions {
  // The operations the user is asked about first.
  readonly asks?: readonly string[];

  // The user's own rules decide in place of asks, with the app's own settings of consent.
  readonly isRuled?: boolean;

  // How many wakes in a row the user lets threads give each other. Left out, the user sets none.
  readonly wakeLimit?: number;

  // The operations whose tools the model holds from the start, for a model that loads the rest. Left
  // out, the model loads none, so a scripted answer may call any tool at once.
  readonly startsLoaded?: readonly string[];

  // What brings the model context. Left out, nothing does.
  readonly contextSources?: readonly ContextSource[];
}

// What a start of nixie may change from the one before it.
interface Facts {
  readonly outage: Outage | null;
}

// The conversation on the real threads, agent, timers and files services, with the regular tools and a
// scripted model. The worker loops run on the manual clock.
export async function startAssistantHost(options: AssistantHostOptions = {}) {
  const scripted = buildScriptedProvider();
  const storage = createOutsideStorage().storage;
  const model = { contextWindow: 200_000 };

  // A test holds the pictures that come by post until this resolves.
  const post = { arrives: Promise.resolve() };

  // Whether each read of a file for words fails, and how many did.
  const fileReads = { isBroken: false, failed: 0 };

  // What each kind of thread may do, which a test changes as an update of nixie would.
  const columns = new Map(COLUMNS);

  // The user's zone, which a test changes as the user would.
  const zone = { name: ZONE };

  // The models that the user marked for tasks, which a test sets.
  const taskModels: NamedModel[] = [];

  // The accounts that are on, which a test sets.
  const accounts: TaskAccount[] = [];

  // What each request of a task costs, or null while its model has no price.
  const prices: { dollarsEach: number | null } = { dollarsEach: 0 };
  let facts: Facts = { outage: null };
  const readZone = () => Promise.resolve(zone.name);

  const build = () => {
    const held: { agent: AgentService | null } = { agent: null };
    const filing = buildNixieFiles(storage, (bytes) => bytes);

    const chat = createConversation({
      renderSystem: () => Promise.resolve('You help your human.'),
      ownerName: 'your human',
      readZone,
      wordForUser: (wired, message) => {
        invariant(held.agent !== null, 'nixie has not started');

        return held.agent.wordForUser(wired, message, 'conversation');
      },
      readDeviceName: (_wired, cause) =>
        Promise.resolve(cause.find((one) => one.type === 'devices.session')?.id ?? null),
      readToolUses: (wired, query) => {
        invariant(held.agent !== null, 'nixie has not started');

        return held.agent.readToolUses(wired, query);
      },
    });

    const time = createTime({
      readZone,
      readZoneSource: () => Promise.resolve('settings'),
    });

    const shed = createShed({
      at: (moment) => (moment === 'posted' ? post.arrives : Promise.resolve()),
    });

    const devices = buildDevices();
    const market = buildMarket();
    const letters = buildPost();
    const chores = buildChores({ workOn: () => 'over' });

    const yard = buildYard({
      dig: (bed) => Promise.resolve(`dug ${bed}`),
      fetch: (page) => Promise.resolve(`the page ${page}`),
      plant: () => {},
    });

    const rules = createRules({
      consent: buildNixieConsent(ACTORS, { canTap: false, isPresent: () => false }),
      readZone,
      grants: {
        read: async (wired, subject): Promise<Grant | null> => {
          const grant = await tasks.readTaskGrant(wired, subject);

          return grant === null ? null : { ...grant, actorID: ASSISTANT.id };
        },
      },
    });

    const tasks = createTasks({
      threadID: 'conversation',
      listTriggers: () =>
        [...TRIGGERS, 'conversation.quiet'].map((name) => ({ name, description: `${name} comes` })),
      settingTools: TASK_SETTING_TOOLS,
      listModels: () => Promise.resolve(taskModels),
      accounts: { types: ['mail.account'], list: () => Promise.resolve(accounts) },
      readPassed: time.readPassed,
      listTools: () => listTestTaskTools(columns.get('tasks') ?? [], market),
      renderSystem: (_wired, task) => Promise.resolve(`You are the task "${task.name}".`),
      time: TIME_OPERATIONS,
      ownerName: 'your human',
      isOwner: (actor) => actor.id === USER.id,
      findPrice: () => Promise.resolve(prices.dollarsEach),
      rules: {
        offer: (wired, task, grant, ...args) =>
          rules.offerGrant(wired, task, { ...grant, actorID: ASSISTANT.id }, ...args),
        takeBack: rules.takeBackGrant,
        trim: rules.trimGrant,
        parsePlaces: rules.parseGrantPlaces,
        collectWiderPlaces: rules.collectWiderPlaces,
      },
    });

    const service = threads.create({
      actorID: ASSISTANT.id,
      userID: USER.id,
      operationsFor: (kind) => columns.get(kind) ?? WORK,
      isKindNamed: () => true,
      wakeLimit: { times: (wired) => tasks.readWakeLimit(wired), tells: 'conversation' },
      isRecordSearchable: true,
      scrubText: (text) => text,
      giveFiles: filing.give,
    });

    const running = agent.create({
      harness: () => scripted.provider,
      watchedThreadID: 'conversation',
      files: filing.readThreadFile,
      scrubber: { scrubText: (text) => text, scanText: () => null },
      model: {
        readModel: async (wired, asked) => {
          const named =
            asked.feature === 'tasks' ? await tasks.readTaskModel(wired, asked.threadID) : null;

          // The turn of a task waits while the model that the task names is gone.
          return named === null || taskModels.some((one) => one.name === named)
            ? buildScriptedModel({ ...model, canLoadTools: options.startsLoaded !== undefined })
            : { kind: 'model', provider: 'orchard', text: `${named} is gone.` };
        },
      },
      startsLoaded: options.startsLoaded ?? 'all',
      surfaces: [createToolSurface()],
      toolWording: TOOL_WORDING,
      readThreadNames: async (wired, threadID) => {
        const taskName = await tasks.readTaskName(wired, threadID);

        return { other: taskName === null ? `the ${threadID}` : `"${taskName}"` };
      },
      wordRuling: renderHeld,
      triggers: service.readTriggers,
      readContext: () => Promise.resolve(options.contextSources ?? []),
      words: createModelWords({
        readZone,
        files: {
          subjectType: filing.readThreadFile.subjectType,
          readInfo: (threadID, fileID, wired) => {
            if (fileReads.isBroken) {
              fileReads.failed += 1;

              return Promise.reject(new Error('the files table was busy'));
            }

            return filing.readThreadFile.readInfo(threadID, fileID, wired);
          },
        },
      }),
      ownerName: 'your human',
      appVersion: '2.0.0',
      outage: facts.outage,
    });

    held.agent = running;

    const searching = search.create({
      openKeywordIndex: buildFakeKeywordIndex,
      encoder: {
        id: 'fake',
        open: () => Promise.resolve(buildFakeEncoderSession({ meanings: {} })),
      },
      excludedWords: [],
      report: () => {},
    });

    return {
      chat,
      chores,
      devices,
      filing,
      letters,
      outbox: service.outbox,
      rules,
      running,
      features: [
        chat.feature,
        time.feature,
        shed.feature,
        yard,
        devices.feature,
        chores.feature,
        tasks.feature,
        rules.feature,
        market,
        letters.feature,
      ] as const,
      services: [filing, timers.create({ readZone }), searching, service, running] as const,
    };
  };

  let parts = build();

  const stubPolicy: Policy = (_wired, input) =>
    Promise.resolve({
      kind: options.asks?.includes(input.operation) === true ? 'ask' : 'allow',
      reason: { text: 'The rules say so.', credits: [] },
    });

  // The rules under test decide actions. The scripted model's place is always allowed.
  const ownPolicy: Policy = (wired, input) =>
    input.check.kind === 'reach' ? stubPolicy(wired, input) : parts.rules.policy(wired, input);

  const policy = options.isRuled === true ? ownPolicy : stubPolicy;

  let testHost = await startTestHost({
    features: parts.features,
    services: parts.services,
    actors: [USER, ASSISTANT],
    startMs: START_MS,
    workers: 'running',
    policy,
    resultsKeptMs: RESULTS_KEPT_MS,
    outbox: (wired, notice) => parts.outbox(wired, notice),
    onAnswered: (wired, answered) => parts.rules.recordAnswer(wired, answered),
  });

  const clock = testHost.clock;

  await testHost.host.writePorts((wired) => parts.chat.open(wired));

  // Does one action as the user, and returns how it came out.
  const attempt = async (operation: string, input: unknown, cause: readonly SubjectRef[] = []) => {
    // Each shares its tool name with the user's own way to message a task.
    const reach = listAllReach<OperationsOf<typeof parts.features, typeof parts.services>>(parts, [
      'tasks.message',
      'tasks.send',
    ]);

    const capability = testHost.host.capability(USER, reach, { cause });

    const result = await capability.actByName(operation, input);

    await waitForQuiet();

    return result;
  };

  const act = async (
    operation: string,
    input: unknown,
    cause: readonly SubjectRef[] = [],
  ): Promise<unknown> => {
    const result = await attempt(operation, input, cause);

    invariant(result.kind === 'done', `${operation} ended ${JSON.stringify(result)}`);

    return result.value;
  };

  if (options.wakeLimit !== undefined) {
    await act('tasks.set-wake-limit', { times: options.wakeLimit });
  }

  const readQuestions = async () => {
    const reader = testHost.host.capability(USER, ['kernel.questions']);

    const open = await reader.act('kernel.questions', { state: 'open' });

    invariant(open.kind === 'done', 'the questions read was refused');

    return open.value;
  };

  const listTaskThreadIDs = async (): Promise<readonly string[]> => {
    const opened = await testHost.store.withReadTransaction((tx) =>
      EVENTS_OWNER.toTables(tx)
        .selectFrom('events_log')
        .select('subject_id')
        .where('kind', '=', 'threads.opened')
        .where('subject_id', 'like', 'tasks/%')
        .orderBy('seq')
        .execute(),
    );

    return opened.map((row) => row.subject_id);
  };

  return {
    startMs: START_MS,
    script: scripted.push,
    requests: scripted.requests,
    model,
    prices,
    taskModels,
    accounts,
    parcels: post,
    fileReads,
    columns,
    zone,
    clock,
    act,
    attempt,
    listProposals: async (filter: ProposalFilter, cause: readonly SubjectRef[]) => {
      const reader = testHost.host.capability(ASSISTANT, ['kernel.questions'], { cause });

      const listed = await reader.act('kernel.questions', filter);

      invariant(listed.kind === 'done', 'the assistant read the waiting proposals');

      return listed.value;
    },
    settle: () => waitForQuiet(),

    // Takes in a letter from each sender as a source of outside news would, in one look, now.
    takeInLetter: async (box: string, ...senders: readonly string[]) => {
      await testHost.write(parts.letters.feature, async (tx) => {
        for (const sender of senders) {
          await parts.letters.takeIn(tx, {
            box,
            sender,
            subject: 'The tiles',
            takenAtMs: clock.now(),
          });
        }
      });

      await waitForQuiet();
    },

    // Every byte of the store, as text.
    readStoredText: () => Buffer.from(testHost.store.readBytes()).toString('latin1'),

    listTaskThreadIDs,
    rebuildOnRestart: () => seedStaleProjections(testHost.store),
    readCleanupEvents: async () => {
      const queued = await testHost.readKindPayloads('tasks.transcript-queued');
      const erased = await testHost.readKindPayloads('tasks.transcript-erased');

      return { queued: queued.length, erased: erased.length };
    },
    readThreadFile: (threadID: string, fileID: string) =>
      parts.filing.readThreadFile.readInfo(threadID, fileID),

    // What the model read and wrote that the log can still open, for each thread of tasks in the order
    // they opened.
    readTaskTranscripts: async () => {
      const threadIDs = await listTaskThreadIDs();

      return Promise.all(
        threadIDs.map(async (threadID) => {
          const entries = await act('agent.transcript', { threadID });

          return TRANSCRIPT.parse(entries).flatMap((entry) => entry.text ?? []);
        }),
      );
    },

    // What the log keeps of each message of every thread, a forgotten one as erased.
    readThreadEvents: () =>
      Promise.all(
        ['threads.delivered', 'threads.said'].map((kind) => testHost.readKindPayloads(kind)),
      ),

    readQuietWindow: async () => {
      const events = await testHost.readOpenedLog();

      return events.findLast((event) => event.envelope.kind === 'conversation.quiet-armed')
        ?.envelope.subject;
    },
    readLateMessageID: async () => {
      const row = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .innerJoin('events_references', 'events_references.event_id', 'events_log.event_id')
          .select('events_log.subject_id')
          .where('kind', '=', 'threads.delivered')
          .where('role', '=', 'quotes')
          .where('target_type', '=', 'kernel.action')
          .executeTakeFirstOrThrow(),
      );

      return row.subject_id;
    },

    // Damages the clear fields of the first event of the kind, as a failing disk would.
    damageClear: async (kind: string) => {
      const row = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx)
          .selectFrom('events_log')
          .select('event_id')
          .where('kind', '=', kind)
          .orderBy('seq')
          .executeTakeFirstOrThrow(),
      );

      await seedDamagedClear(testHost.store, row.event_id);
    },

    // The kinds of the events the log can still open that hold the text, as an export would.
    readKindsHolding: async (text: string) => {
      const kinds = await testHost.store.withReadTransaction((tx) =>
        EVENTS_OWNER.toTables(tx).selectFrom('events_log').select('kind').distinct().execute(),
      );

      const payloads = await Promise.all(kinds.map((row) => testHost.readKindPayloads(row.kind)));

      return kinds
        .filter((_row, index) => JSON.stringify(payloads[index]).includes(text))
        .map((row) => row.kind);
    },

    // Moves the time on, and lets nixie finish what came due.
    pass: async (durationMs: number) => {
      clock.advance(durationMs);

      await waitForQuiet();
    },

    // Posts as the user, and returns the message's ID.
    post: async (input: object, cause: readonly SubjectRef[] = []) => {
      const posted = await act('conversation.post', input, cause);

      return z.object({ messageID: z.string() }).parse(posted).messageID;
    },
    read: (input: object = {}) => act('conversation.read', input),

    // Uploads a picture as the user, and returns its file ID.
    upload: async (name: string) => {
      const bytes = await encodeTestPicture({ width: 4, height: 3 }, 'png');
      const made = await act('files.upload', { mediaType: 'image/png', bytes: bytes.length });

      const fileID = z.object({ file: z.string() }).parse(made).file;

      await parts.filing.web.writeUpload(fileID, { name, bytes });

      return fileID;
    },

    // Reminds the user in the conversation, as a feature of its own, in words that name atMs.
    remind: async (about: string, dueAtMs = clock.now(), atMs = dueAtMs) => {
      await testHost.host.writePorts((wired) =>
        parts.devices.messages.deliver(wired, 'conversation', 'nudge', {
          key: about,
          value: { atMs, about },

          wake: true,
          dueAtMs,
        }),
      );

      await waitForQuiet();
    },

    // What a new wait of the conversation just missed, in words.
    wordRecent: (recent: Recent) =>
      testHost.host.writePorts((wired) => parts.running.wordMessage(wired, recent, 'conversation')),

    // Passes on words to the conversation, as a feature of its own, with the parts that were pasted.
    relay: async (text: string, pasted: readonly PastedSpan[]) => {
      await testHost.host.writePorts((wired) =>
        parts.devices.messages.deliver(wired, 'conversation', 'text', {
          key: text,
          value: { text, pasted: [...pasted] },

          wake: true,
        }),
      );

      await waitForQuiet();
    },

    // What each run of a chore heard, by run.
    readChores: () => testHost.read(parts.chores.feature, (tx) => parts.chores.readHeard(tx)),

    // Opens a file as the user, by its short ID, and returns how many bytes it holds.
    openFile: async (shortID: string) => {
      const found = await testHost.host.shortIDs.resolve(shortID);

      invariant(found !== null, `nothing has the short ID ${shortID}`);

      await act('files.open', { file: found.id });

      const opened = await parts.filing.web.readOpened(found.id);

      return opened.kind === 'read' ? opened.bytes.length : null;
    },

    readShortID: (subject: SubjectRef) => testHost.host.shortIDs.readShortID(subject),

    // What the newest of the model's requests adds: its last message, as the model reads it.
    readLastInput: () => pickLastInput(scripted.requests.at(-1)),

    readQuestions,

    // Answers the oldest open question as the user.
    answer: async (choice: 'approve' | 'reject') => {
      const [question] = await readQuestions();

      invariant(question?.description.kind === 'drawn', 'no question is open');

      await act('kernel.answer', {
        questionID: question.id,
        choice,
        seenDescriptionVersion: question.description.version,
      });
    },

    // Stops nixie, and starts it again once the time has passed.
    sleep: async (durationMs: number) => {
      const fromMs = clock.now();

      facts = { outage: { fromMs, toMs: fromMs + durationMs } };
      parts = build();

      const restarting = testHost.restart(parts.features, parts.services);

      clock.advance(durationMs);

      testHost = await restarting;

      await waitForQuiet();
    },
  };
}
