import type { ModelProvider } from '@heynixie/agent';
import { buildNixieClient, clientHeaderName } from '@heynixie/contract';
import type { NixieClient } from '@heynixie/contract';
import { createLiveFeeds } from '@heynixie/http-surface';
import type { Clock, IDSource } from '@heynixie/kernel';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { serveWeb } from '../../serve/serve-web.ts';
import type { NixieHost } from '../../start/open-nixie-host.ts';
import { startTestNixie } from '../../start/test-utils/start-test-nixie.ts';
import type { AddToNixie } from '../../start/test-utils/start-test-nixie.ts';
import { buildScriptedModels } from '../build-scripted-models.ts';
import type { InstalledStore } from '../write-installed-store.ts';

export interface UpgradeNixiePlan {
  readonly store: InstalledStore;
  readonly clock: Clock;
  readonly ids: IDSource;
  readonly provider: ModelProvider;
  readonly add?: AddToNixie;
}

export interface UpgradeNixie {
  readonly nixie: NixieHost;

  // A client that signed in with this token, as a device that was there before does.
  readonly connect: (token: string) => NixieClient;
  readonly stop: () => Promise<void>;
}

const ORIGIN = 'http://nixie.test';

// Starts the standard distribution on an installed store, with its web contract and a model that
// answers from a script. The caller stops it.
export async function startUpgradeNixie(plan: UpgradeNixiePlan): Promise<UpgradeNixie> {
  const io = { clock: plan.clock, ids: plan.ids, log: throwHookFailure };

  const started = await startTestNixie({
    config: { ...plan.store, homeZone: 'UTC' },
    deps: {
      ...io,
      origin: ORIGIN,
      model: { ...buildScriptedModels(), harness: () => plan.provider },
    },
    ...(plan.add === undefined ? {} : { add: plan.add }),
  });

  invariant(started.kind === 'started', () => `no start: ${JSON.stringify(started)}`);

  const nixie = started.nixie;
  const web = serveWeb(nixie, { clock: plan.clock, log: nixie.log, live: createLiveFeeds(io) });

  return {
    nixie,
    connect: (token) =>
      buildNixieClient({
        baseURL: ORIGIN,
        fetch: (input: string, init: RequestInit) => web.answerRequest(new Request(input, init)),
        headers: { [clientHeaderName]: 'upgrade-test', authorization: `Bearer ${token}` },
      }),
    stop: async () => {
      await nixie.stop({ graceMs: 0 });
    },
  };
}
