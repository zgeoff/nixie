import { agent, createModelWords } from '@heynixie/agent';
import { SESSION_SUBJECT_TYPE, createDevices } from '@heynixie/devices';
import { files } from '@heynixie/files';
import type { FileStorage } from '@heynixie/files';
import type { Actor } from '@heynixie/kernel';
import { sandboxes } from '@heynixie/sandboxes';
import type { SandboxesOptions } from '@heynixie/sandboxes';
import { search } from '@heynixie/search';
import { buildFakeEncoderSession } from '@heynixie/search/test-utils';
import { secrets } from '@heynixie/secrets';
import { openKeywordIndex } from '@heynixie/store-sqlite';
import { threads } from '@heynixie/threads';
import { timers } from '@heynixie/timers';
import { createToolSurface } from '@heynixie/tool-surface';
import { TALK_MODEL_SUBJECT } from './build-talk-feature.ts';
import type { createTestModel } from './create-test-model.ts';
import { makeTestGuestScan } from './make-test-guest-scan.ts';

// What outlives a host, as what is outside nixie does.
export interface TestOutside {
  readonly model: ReturnType<typeof createTestModel>;
  readonly storage: FileStorage;
  readonly runtime: SandboxesOptions['runtime'];
  readonly guestProxies: NonNullable<SandboxesOptions['guestProxies']>;
}

export interface TestServiceOptions {
  readonly threadID: string;
  readonly owner: Actor;
  readonly assistant: Actor;
  readonly zone: string;

  // The operations of the features, which the thread may use.
  readonly listOperations: () => readonly string[];
}

// Every core service that a feature can use, for one host.
export function buildTestServices(outside: TestOutside, options: TestServiceOptions) {
  const devices = createDevices({
    sessionKinds: [{ name: 'app', actor: options.owner, hasFeed: true }],
    origin: null,
    transport: 'http',

    // With hooks, devices also reads whether a passkey is live. No feature here hears of one.
    passkeyHooks: {
      onAdded: () => Promise.resolve(),
      onEnd: () => Promise.resolve(),
      readNeeds: () => Promise.resolve([]),
    },
  });

  const secretsService = secrets.create({
    alsoKnown: new Set(),
    browsers: {
      isSessionOpen: devices.isSessionOpen,
      sessionType: SESSION_SUBJECT_TYPE,
      returnURL: 'https://nixie.test/return',
    },
  });

  const filing = files.create({
    storage: outside.storage,
    userID: options.owner.id,
    threadType: 'threads.thread',
    opensUploads: (threadID) => threadID === options.threadID,
    scrubBytes: secretsService.scrubBytes,
    uploads: [{ types: ['image/png', 'image/jpeg', 'text/plain'], maxBytes: 25 * 1024 * 1024 }],
  });

  const threading = threads.create({
    actorID: options.assistant.id,
    userID: options.owner.id,
    operationsFor: () => options.listOperations(),
    isKindNamed: () => true,
    wakeLimit: { times: 4, tells: options.threadID },
    isRecordSearchable: true,
    scrubText: secretsService.scrubText,
    giveFiles: filing.give,
    homeZone: options.zone,
    wordRecent: (wired, recent, threadID): Promise<string | null> =>
      running.wordMessage(wired, recent, threadID),
  });

  const readZone = threading.readZone;
  const timing = timers.create({ readZone });

  const searching = search.create({
    // The real index, in memory, because another one would give other answers.
    openKeywordIndex,
    encoder: {
      id: 'fake',
      open: () => Promise.resolve(buildFakeEncoderSession({ meanings: {} })),
    },
    report: (failure) => {
      throw new Error(`search failed: ${failure.detail}`);
    },
  });

  const boxes = sandboxes.create({
    runtime: outside.runtime,
    guestProxies: outside.guestProxies,
    scan: makeTestGuestScan(
      secretsService.scanText,
      secretsService.unsealing.pageChecks.findRequestRefusal,
    ),
    onFailure: (failure) => {
      throw new Error(`a sandbox failed: ${String(failure.error)}`);
    },
  });

  const running = agent.create({
    harness: outside.model.harness,
    model: {
      readModel: outside.model.readModel,
      wakesOn: [TALK_MODEL_SUBJECT],
      asks: { readModel: outside.model.readAskedModel },
    },
    scrubber: secretsService,
    watchedThreadID: options.threadID,
    readContext: () => Promise.resolve([]),
    words: createModelWords({ readZone, files: filing.readThreadFile }),
    files: filing.readThreadFile,
    ownerName: options.owner.label,
    startsLoaded: 'all',
    surfaces: [createToolSurface()],
    triggers: threading.readTriggers,
    appVersion: '0.0.0',
    outage: null,
  });

  return {
    devices,
    secrets: secretsService,
    files: filing,
    threads: threading,
    agent: running,
    search: searching,
    readZone,
    all: [devices, secretsService, timing, filing, searching, boxes, threading, running] as const,
  };
}
