import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { BackupStaging } from '@heynixie/backup-set';
import type { CodingService } from '@heynixie/coding';
import { openUserPage } from '@heynixie/computer/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { SESSION_SUBJECT_TYPE } from '@heynixie/devices';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import type { EventLog } from '@heynixie/events';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { createStoreStorage } from '@heynixie/files';
import { checkNetworkPass, openInstallation } from '@heynixie/kernel';
import type {
  Clock,
  Feature,
  HostPlan,
  JsonValue,
  Log,
  Presence,
  SubjectRef,
  UntypedCapability,
} from '@heynixie/kernel';
import { startManualHost, waitForQuiet } from '@heynixie/kernel/test-utils';
import { toErrorFields } from '@heynixie/logger';
import type { FastmailMailbox } from '@heynixie/mailhost-fastmail/test-utils';
import { createFakeProxies } from '@heynixie/sandboxes/test-utils';
import type { Store } from '@heynixie/storage';
import { openInlineStore } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { closeUnstartedSearch } from '../../start/close-unstarted-search.ts';
import { NIXIE_ROLES } from '../../start/constants.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { buildTestNixie } from '../../start/test-utils/start-test-nixie.ts';
import type { NixieRuntime } from '../../types.ts';
import { answerStoryMail } from './answer-story-mail.ts';
import { answerStoryRequest } from './answer-story-request.ts';
import { buildStoryModel } from './build-story-model.ts';
import { buildStoryPages } from './build-story-pages.ts';
import { buildStoryShed } from './build-story-shed.ts';
import { HOUR_MS, IDLE_WAKE_MS, JSON_VALUE, STORY_ROOT_KEY } from './constants.ts';
import { followStoryScreen } from './follow-story-screen.ts';
import { openStoryScripts } from './open-story-scripts.ts';
import type { ChangeFeatures, StoryNixie } from './types.ts';

interface StoredNixiePlan {
  readonly dataPath: string;
  readonly clock: Clock;

  // write runs the story. check rebuilds every projection from the log, and holds every send.
  readonly purpose: 'write' | 'check';
  readonly origin?: string;
  readonly changeFeatures?: ChangeFeatures;

  // Holds the sandboxes, the computer's among them, which outlive a restart.
  readonly runtime: NixieRuntime;

  // The way to the coding service, whose sessions outlive a restart.
  readonly codingService: CodingService;

  // The mailbox at the mail service, which outlives a restart too.
  readonly mailbox: FastmailMailbox;

  // The folder nixie shares with the backup job, which outlives a restart too.
  readonly staging: BackupStaging;

  // Answers on every socket, because only a call opens one.
  readonly speech: StoryNixie['speech'];

  // Gets each line, such as one for a commit hook that threw in an index in memory.
  readonly log: Log;
}

export type StoredNixie =
  | {
      readonly kind: 'started';
      readonly act: StoryNixie['act'];
      readonly actAs: StoryNixie['actAs'];
      readonly actOn: StoryNixie['actOn'];
      readonly checkToken: StoryNixie['checkToken'];
      readonly upload: StoryNixie['upload'];
      readonly devices: StoryNixie['devices'];
      readonly finishSignIn: StoryNixie['finishSignIn'];
      readonly openLiveView: StoryNixie['openLiveView'];
      readonly followScreen: StoryNixie['followScreen'];
      readonly runWorker: StoryNixie['runWorker'];
      readonly failWorker: StoryNixie['failWorker'];
      readonly openSound: StoryNixie['openSound'];
      readonly queueAnswers: StoryNixie['queueAnswers'];
      readonly readLastSeen: StoryNixie['readLastSeen'];

      // What is wrong with the answers queued so far, or null once each request took one.
      readonly findAnswersIssue: () => string | null;

      // Resolves once the log holds each change in what fails, which nixie writes on its own.
      readonly finishWrites: () => Promise<void>;

      // A second log on the same store, which opens every event.
      readonly source: { readonly store: Store; readonly log: EventLog };
      readonly stop: () => Promise<void>;
    }
  | { readonly kind: 'refused'; readonly reason: string; readonly detail: string };

// The line of history that each copy of the store is on.
const LINE_ID = 'story';
const uploadRoom = z.object({ file: z.string() });
const liveView = z.object({ connectionID: z.string(), actionID: z.string() });

// Starts the standard distribution on a store with the story's key, with a model that answers
// only what is queued, stand-ins for the network and for each copy of the store, a feature that keeps
// secrets and saves files, and no worker running. The caller stops it.
export async function startStoredNixie(plan: StoredNixiePlan): Promise<StoredNixie> {
  await using cleanup = new AsyncDisposableStack();

  const store = await openInlineStore(plan.dataPath, { log: plan.log });

  // The kernel can throw before or after closing the store. Both callers share its close promise.
  let kernelFailure: { readonly error: unknown } | undefined;

  cleanup.defer(async () => {
    try {
      await store.close();
    } catch (error) {
      if (kernelFailure === undefined || error !== kernelFailure.error) {
        throw error;
      }
    }
  });

  const keyRing = openLocalKeyRing(STORY_ROOT_KEY);

  if (plan.purpose === 'check') {
    await seedStaleProjections(store);
  }

  const installation = await openInstallation(store, {
    keyRing,
    clock: plan.clock,
    ids: systemIDs,
    roles: NIXIE_ROLES,
    rootKeyTexts: [],
    beforeUpgrade: null,
    endUpgrade: null,
  });

  if (installation.kind === 'refused') {
    try {
      await cleanup.disposeAsync();

      return installation;
    } catch (error) {
      const detail = `${installation.detail}; store failed to close: ${toErrorFields(error).error}`;

      return { ...installation, detail };
    }
  }

  const log = openEventLog({ keyRing, ids: systemIDs, projections: [], inMemory: [] });
  const scripted = buildScriptedProvider();
  const queued = { count: 0 };

  const scripts = await openStoryScripts(plan.runtime);

  const nixie = buildTestNixie(
    installation.actors,
    {
      homeZone: 'UTC',
      clock: plan.clock,
      ids: systemIDs,
      log: plan.log,
      fileStorage: createStoreStorage(store),
      ...(plan.origin === undefined ? {} : { origin: plan.origin }),
      model: buildStoryModel(scripted.provider, plan.runtime),
      code: { runtime: plan.runtime, image: 'orchard-code' },
      codingService: plan.codingService,
      computer: { runtime: plan.runtime, image: 'orchard-computer' },
      guestProxies: createFakeProxies().guestProxies,
      scripts,
      pages: buildStoryPages(plan.runtime),
      wakeAfterMs: IDLE_WAKE_MS,
      backups: {
        everyMs: HOUR_MS,
        staging: plan.staging,
        copyStore: async () => {
          const logSeq = await store.withReadTransaction((tx) => log.readHeadSeq(tx));

          return { copyID: 'copy', logSeq, lines: [{ lineID: LINE_ID, fromSeq: 0 }] };
        },
        probeLacksFiles: () => Promise.resolve(false),
        readLineID: () => Promise.resolve(LINE_ID),
        openCopy: () => Promise.resolve({ kind: 'opens', takenAtMs: plan.clock.now() }),
      },
      network: {
        localOrigins: new Set(),
        fetch: async (pass, url, init) => {
          const checked = checkNetworkPass(pass, url);

          const signals = [checked.signal, init?.signal].filter(
            (signal) => signal instanceof AbortSignal,
          );

          const mail = await answerStoryMail(
            new Request(url, { ...init, signal: AbortSignal.any(signals) }),
            plan.mailbox,
          );

          if (mail !== null) {
            checked.noteHeard();

            return mail;
          }

          const request = new Request(url, {
            method: init?.method ?? 'GET',
            headers: new Headers(init?.headers),
            body: init?.body ?? null,
          });

          const reply = await answerStoryRequest(request);

          checked.noteHeard();

          return reply;
        },
        connect: (pass, url) => {
          checkNetworkPass(pass, url);

          return plan.speech.connect(url);
        },
      },
    },
    buildStoryShed,
  );

  cleanup.defer(() => nixie.built.search.close());

  const hostPlan: HostPlan<readonly Feature[]> = {
    ...nixie.plan,
    features: plan.changeFeatures?.(nixie.plan.features) ?? nixie.plan.features,
  };

  const sends = plan.purpose === 'check' ? 'held' : 'running';

  const started = await startManualHost(installation, hostPlan, sends).catch((error: unknown) => {
    kernelFailure = { error };
    throw error;
  });

  // A result means the kernel has closed the store or the running host owns it.
  cleanup.move();

  if (started.kind === 'refused') {
    const closing = await closeUnstartedSearch(nixie.built.search);

    return { ...started, detail: [started.detail, ...closing].join('; ') };
  }

  const host = started.host;

  // The host runs no worker loop of its own, so a stop ends the rounds still under way here.
  const stopping = new AbortController();
  const rounds = new Set<Promise<number | null>>();

  const makeYours = (cause: readonly SubjectRef[]) =>
    host.capability(installation.actors.owner, nixie.capabilities.for('you'), {
      transport: 'http',
      inspection: true,
      cause,
    });

  const stop = async () => {
    stopping.abort();

    await Promise.allSettled(rounds);

    const report = await host.stop({ graceMs: 0 });

    invariant(report.errors.length === 0, () => `a stop failed: ${JSON.stringify(report)}`);
  };

  let you: ReturnType<typeof makeYours>;

  try {
    await nixie.built.assistant.openConversation(host);
    await host.writePorts((wired) => nixie.built.assistant.agents.registerOriginal(wired));

    you = makeYours([]);
  } catch (error) {
    await stop().catch((stopError: unknown) => {
      throw new AggregateError([error, stopError], 'stored host startup and stop failed', {
        cause: error,
      });
    });

    throw error;
  }

  return {
    kind: 'started',
    act: (operation, input) => runAct(you, operation, input),
    actAs: (caller, operation, input) => {
      const isAssistant = caller === 'assistant';
      const operations = isAssistant ? [operation] : nixie.capabilities.for(caller);
      const cause = isAssistant ? [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] : [];

      return runAct(
        host.capability(installation.actors[caller], operations, { cause }),
        operation,
        input,
      );
    },
    actOn: (sessionID, operation, input, presence) =>
      runAct(
        makeYours([{ type: SESSION_SUBJECT_TYPE, id: sessionID }]),
        operation,
        input,
        presence,
      ),
    checkToken: async (token) => {
      const devices = nixie.built.devices;

      const checked = await devices.sessions.check(token, { for: 'call' });

      if (checked.kind === 'refused') {
        await devices.recordRefusedToken(checked.sessionID);

        return;
      }

      invariant(checked.kind === 'live', () => `the token was not checked: ${checked.kind}`);
    },
    upload: async (file) => {
      const room = await runAct(you, 'files.upload', {
        mediaType: file.mediaType,
        bytes: file.bytes.length,
      });

      const fileID = uploadRoom.parse(room).file;

      const written = await nixie.built.files.web.writeUpload(fileID, file);

      invariant(written.kind === 'stored', () => `${file.name} was not stored: ${written.kind}`);

      return fileID;
    },
    devices: () => nixie.built.devices,
    finishSignIn: nixie.built.secretsService.finishSignIn,
    openLiveView: async () => {
      const watched = await runAct(you, 'computer.watch', {});
      const page = await openUserPage(nixie.built.computer.watch, liveView.parse(watched));

      return page.connectionID;
    },
    followScreen: (sessionID, screenID) =>
      followStoryScreen(
        nixie.built.screens.serve({ read: host.readPorts, clock: plan.clock }).view,
        sessionID,
        screenID,
      ),
    runWorker: async (name) => {
      const round = started.runWorker(name, stopping.signal);

      rounds.add(round);

      try {
        await round;
      } finally {
        rounds.delete(round);
      }
    },
    failWorker: started.failWorker,
    openSound: (callID) => {
      const browser = nixie.built.calls.sound.open(
        { callID },
        {
          send: (data) => {
            if (typeof data === 'string' && data.startsWith('finished:')) {
              browser.receive(data.replace('finished', 'drained'));
            }

            return true;
          },
          readWaitingBytes: () => 0,
          close: () => {},
        },
      );
    },
    queueAnswers: (...answers) => {
      queued.count += answers.length;

      scripted.push(...answers);
    },
    readLastSeen: () => JSON.stringify(scripted.requests.at(-1)?.messages.at(-1) ?? null),
    findAnswersIssue: () =>
      scripted.requests.length === queued.count && scripted.countLeft() === 0
        ? null
        : `the model was asked ${scripted.requests.length} times and had ${queued.count} answers, of which ${scripted.countLeft()} are left`,
    finishWrites: async () => {
      await waitForQuiet();

      // The store writes in order, so this one lands after those that nixie began.
      await host.writePorts(() => Promise.resolve());
    },
    source: { store, log },
    stop,
  };
}

// Returns what the action gave, and throws unless it is done.
async function runAct(
  capability: UntypedCapability,
  operation: string,
  input: JsonValue,
  presence?: Presence,
): Promise<JsonValue> {
  const options = presence === undefined ? {} : { presence };

  const result = await capability.actByName(operation, input, options);

  if (result.kind !== 'done') {
    throw new Error(`${operation} was not done: ${JSON.stringify(result)}`);
  }

  return JSON_VALUE.parse(result.value);
}
