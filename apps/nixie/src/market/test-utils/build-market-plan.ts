import { openLocalKeyRing } from '@heynixie/events';
import type { Clock, HostPlan, KeyRing } from '@heynixie/kernel';
import { rules } from '@heynixie/rules';
import { sandboxes } from '@heynixie/sandboxes';
import { buildPress, createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import { search } from '@heynixie/search';
import { createSecretDoor, createSecretScrub } from '@heynixie/secrets';
import { createTillFeature } from '@heynixie/secrets/test-utils';
import type { StandInBrowser } from '@heynixie/secrets/test-utils';
import type { Store } from '@heynixie/storage';
import { openKeywordIndex } from '@heynixie/store-sqlite';
import { threads } from '@heynixie/threads';
import { buildDesk, buildYard } from '@heynixie/threads/test-utils';
import type { DeskModel } from '@heynixie/threads/test-utils';
import { wakes } from '@heynixie/wakes';
import { createTextsFeature } from '@heynixie/wakes/test-utils';
import type { HeardText } from '@heynixie/wakes/test-utils';
import { buildErrandsFeature } from './build-errands-feature.ts';

// What the market reaches outside nixie, each a stand-in.
export interface MarketOutside {
  readonly model: DeskModel;
  readonly readTexts: () => readonly HeardText[];
  readonly readPage: (page: string) => Promise<string>;
  readonly post: (letter: unknown) => Promise<string>;
  readonly browser: StandInBrowser;

  // Runs at each named moment of a step, so a test can kill nixie there.
  readonly at?: (moment: string) => Promise<void>;
}

const YOU = 'owner';
const ASSISTANT = 'assistant';

// What each kind of thread may do.
const CAPABILITIES: Readonly<Record<string, readonly string[]>> = {
  desk: ['yard.fetch', 'errands.tell', 'errands.post', 'till.pay', 'threads.read'],
};

// A small distribution of stand-in features on the core services: what a distribution writes, in one
// file.
export function buildMarketPlan(store: Store, clock: Clock, outside: MarketOutside) {
  const scrub = createSecretScrub({ minChars: 8 });

  const door = createSecretDoor({
    clock,
    scrub,
    network: {
      fetch: () => Promise.reject(new Error('the market fetches with no secret')),
      connect: () => Promise.reject(new Error('the market opens no socket')),
    },
    openBrowser: outside.browser.openBrowser,
  });

  const ruling = rules();
  const press = buildPress();
  const computers = createFakeRuntime();
  const texts = createTextsFeature(outside.readTexts);
  const errands = buildErrandsFeature(outside.post);

  const desk = buildDesk({
    model: outside.model,
    ...(outside.at === undefined ? {} : { at: outside.at }),
  });

  const till = createTillFeature({
    uses: door.forFeature({ feature: 'till', type: 'card' }),
    scrub,
  });

  const yard = buildYard({
    dig: () => Promise.reject(new Error('nobody digs at the market')),
    fetch: outside.readPage,
  });

  const threading = threads({
    actorID: ASSISTANT,
    userID: YOU,
    operationsFor: (kind) => CAPABILITIES[kind] ?? [],
    exchange: { limit: 20, tells: 'home' },
    isRecordSearchable: true,
  });

  const features = [
    ruling.feature,
    texts.feature,
    errands,
    desk.feature,
    till.feature,
    yard,
    press.feature,
  ] as const;

  const services = [
    search({ openKeywordIndex, encoder: null, report: () => {} }),
    threading,
    wakes(),
    sandboxes({ runtime: computers.runtime, onFailure: () => {} }),
  ] as const;

  const plan: HostPlan<typeof features, typeof services> = {
    store,
    keyRing: buildMarketKeyRing(),
    clock,
    ids: {
      uuid: () => crypto.randomUUID(),
      bytes: (count) => crypto.getRandomValues(new Uint8Array(count)),
    },
    features,
    services,
    policy: ruling.policy({
      you: YOU,
      readZone: () => 'UTC',
      isFreshTap: () => false,
      widensAccess: 'ask',
      widenByRule: [],
      alwaysAsk: ['till.pay', 'errands.post'],
      presence: 'none',
      latestWordWins: true,
      questionLimitMs: 86_400_000,
    }),
    policyTimeoutMs: 5000,
    scrubText: scrub.scrubText,
    actors: [
      { role: YOU, label: 'you' },
      { role: ASSISTANT, label: 'the assistant' },
    ],
    outbox: { get: () => threading.outbox },
    coreSubjects: [],
    bind: (host) => {
      ruling.bind(host, features);
    },
  };

  return { plan, door, desk, texts, till, press, computers };
}

export function buildMarketKeyRing(): KeyRing {
  return openLocalKeyRing(Uint8Array.from({ length: 32 }, (_, index) => index + 21));
}
