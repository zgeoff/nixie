import { openLocalKeyRing } from '@heynixie/events';
import { createStoreStorage, files } from '@heynixie/files';
import type { FileStorage, FilesOperations } from '@heynixie/files';
import { buildShed } from '@heynixie/files/test-utils';
import { defineCapabilities, openInstallation } from '@heynixie/kernel';
import type { Clock, HostPlan, KeyRing, OperationsOf, StartMode } from '@heynixie/kernel';
import { rules } from '@heynixie/rules';
import { sandboxes } from '@heynixie/sandboxes';
import { buildPress, createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { timers } from '@heynixie/scheduling';
import { search } from '@heynixie/search';
import { secrets, withKeys } from '@heynixie/secrets';
import type { HttpSend, Network } from '@heynixie/secrets';
import { buildPurse } from '@heynixie/secrets/test-utils';
import type { StandInBrowser } from '@heynixie/secrets/test-utils';
import type { Store } from '@heynixie/storage';
import { openKeywordIndex } from '@heynixie/store-sqlite';
import { threads } from '@heynixie/threads';
import type { ThreadsOperations } from '@heynixie/threads';
import { buildDesk, buildYard } from '@heynixie/threads/test-utils';
import type { DeskModel } from '@heynixie/threads/test-utils';
import { wakes } from '@heynixie/wakes';
import { createTextsFeature } from '@heynixie/wakes/test-utils';
import type { HeardText } from '@heynixie/wakes/test-utils';
import { buildBellsFeature } from './build-bells-feature.ts';
import { buildErrandsFeature } from './build-errands-feature.ts';

// What the market reaches outside nixie, each a stand-in.
export interface MarketOutside {
  readonly model: DeskModel;
  readonly readTexts: () => readonly HeardText[];
  readonly readPage: (page: string) => Promise<string>;

  // The network: what every secret in a request leaves through.
  readonly send: HttpSend;
  readonly browser: StandInBrowser;

  // Left out, the bytes stay in nixie's own store.
  readonly storage?: FileStorage;

  // Runs at each named moment of a step, so a test can kill nixie there.
  readonly at?: (moment: string) => Promise<void>;
}

export interface MarketStart {
  readonly store: Store;
  readonly clock: Clock;
  readonly mode: StartMode;

  // Copies the store before an upgrade changes it.
  readonly beforeUpgrade?: () => Promise<void>;
}

// A small distribution of stand-in features on the core services: what a distribution writes, in one
// file.
export async function createMarketPlan(start: MarketStart, outside: MarketOutside) {
  const store = start.store;
  const at = outside.at ?? (() => Promise.resolve());

  const platform = {
    clock: start.clock,
    keyRing: buildMarketKeyRing(),
    ids: {
      uuid: () => crypto.randomUUID(),
      bytes: (count: number) => crypto.getRandomValues(new Uint8Array(count)),
    },
  };

  const installation = await openInstallation(store, {
    ...platform,
    roles: { you: 'you', assistant: 'the assistant' },
    mode: start.mode,
    ...(start.beforeUpgrade === undefined ? {} : { beforeUpgrade: start.beforeUpgrade }),
  });

  if (installation.kind === 'refused') {
    throw new Error(`the installation did not open: ${installation.detail}`);
  }

  const you = installation.actors.you;
  const assistant = installation.actors.assistant;

  // Secrets leave through the network and the browser, which take keys in place of them.
  const network: Network = {
    fetch: outside.send,
    connect: () => Promise.reject(new Error('the market opens no socket')),
  };

  const vault = secrets({ send: network.fetch });
  const web = withKeys(network, vault.keys);
  const fillPage = outside.browser.takeKeys(vault.keys);
  const ruling = rules();
  const texts = createTextsFeature(outside.readTexts);
  const desk = buildDesk({ model: outside.model, at });
  const press = buildPress();
  const purse = buildPurse(fillPage);
  const shed = buildShed({ at });

  const yard = buildYard({
    dig: () => Promise.reject(new Error('nobody digs at the market')),
    fetch: outside.readPage,
  });

  const features = [
    ruling.feature,
    texts.feature,
    buildErrandsFeature(web.fetch),
    buildBellsFeature(at),
    desk.feature,
    purse.feature,
    shed.feature,
    yard,
    press.feature,
  ] as const;

  const capabilities = defineCapabilities<
    OperationsOf<typeof features> & ThreadsOperations & FilesOperations
  >()({
    'bells.set': ['you', 'desk'],
    'desk.post': ['you'],
    'errands.connect': ['you'],
    'errands.tell': ['you', 'desk'],
    'errands.post': ['you', 'desk'],
    'purse.pay': ['you', 'desk'],
    'purse.add': ['you'],
    'purse.forget': ['you'],
    'shed.paint': ['you', 'desk'],
    'shed.look': ['you', 'desk'],
    'shed.order': ['you'],
    'yard.fetch': ['you', 'desk'],
    'yard.forget': ['you'],
    'yard.plant': ['you'],
    'yard.dig': ['you'],
    'threads.read': ['you', 'desk'],
    'threads.pause': ['you'],
    'threads.resume': ['you'],
    'files.upload': ['you'],
    'files.open': ['you'],
    'rules.list': ['you'],
    'rules.history': ['you'],
    'rules.change': ['you'],
    'rules.test': ['you'],
    'rules.propose-job': ['you'],
    'kernel.activity': ['you', 'desk'],
    'kernel.actors': ['you'],
    'kernel.answer': ['you'],
    'kernel.forget': ['you'],
    'kernel.health': ['you'],
    'kernel.holds': ['you'],
    'kernel.pause': ['you'],
    'kernel.questions': ['you'],
    'kernel.result': ['you'],
    'kernel.resume': ['you'],
    'kernel.withdraw': ['you'],
  });

  const keeping = files({
    storage: outside.storage ?? createStoreStorage(store),
    userID: you.id,
    threadType: 'threads.thread',
    uploads: [{ types: ['image/png'], maxBytes: 5 * 1024 * 1024, maxPerMessage: 4 }],
  });

  const threading = threads({
    actorID: assistant.id,
    userID: you.id,
    operationsFor: capabilities.forKind,
    exchange: { limit: 20, tells: 'home' },
    giveFiles: keeping.give,
    isRecordSearchable: true,
  });

  const computers = createFakeRuntime();

  const services = [
    timers(),
    search({ openKeywordIndex, encoder: null, report: () => {} }),
    keeping,
    vault,
    threading,
    wakes(),
    sandboxes({ runtime: computers.runtime, onFailure: () => {} }),
  ] as const;

  const plan: HostPlan<typeof features, typeof services> = {
    ...platform,
    store,
    features,
    services,
    capabilities,
    policy: ruling.policy({
      you: you.id,
      readZone: () => 'UTC',
      isFreshTap: () => false,
      widensAccess: 'ask',
      widenByRule: [],
      alwaysAsk: ['purse.pay', 'errands.post'],
      presence: 'none',
      latestWordWins: true,
      questionLimitMs: 86_400_000,
    }),
    policyTimeoutMs: 5000,
    scrubText: vault.scrubText,

    // What the kernel still takes by hand, until the build drops them.
    actors: installation.roles,
    outbox: { get: () => threading.outbox },
    coreSubjects: [],
    bind: (host) => {
      ruling.bind(host, features);
    },
  };

  return {
    plan,
    beforeUpgrade: installation.beforeUpgrade,
    you,
    reach: capabilities.for('you'),
    vault,
    files: keeping,
    desk,
    texts,
    press,
    computers,
  };
}

export function buildMarketKeyRing(): KeyRing {
  return openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 21));
}
