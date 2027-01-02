import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { createLiveFeeds } from '@heynixie/http-surface';
import { checkNetworkPass } from '@heynixie/kernel';
import { readSocketPath, serveStarting } from '@heynixie/local-server';
import type { Network } from '@heynixie/network';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import type { Clock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { openHostCommands } from '../host/open-host-commands.ts';
import { serveWeb } from '../serve/serve-web.ts';
import { systemIDs } from '../start/system-ids.ts';
import { startTestNixie } from '../start/test-utils/start-test-nixie.ts';
import type { NixieModelDeps } from '../start/types.ts';
import { connectStoredModels } from './connect-stored-models.ts';
import { getTestAgent } from './get-test-agent.ts';
import { buildStandInNetwork } from './recover/build-stand-in-network.ts';
import type { TestModels } from './types.ts';
import type { InstalledStore } from './write-installed-store.ts';

export interface NotifiedJourneyPlan {
  readonly store: InstalledStore;
  readonly clock: Clock;

  // The web client's build.
  readonly webDir: string;

  // The model that answers; left out, nixie runs none.
  readonly model?: NixieModelDeps & TestModels;

  // The address of the stand-in for each origin that has one, such as a speech service.
  readonly standIns?: Readonly<Record<string, string>>;
}

interface PostedPush {
  readonly url: string;
  readonly body: Uint8Array;
}

// Serves the standard distribution on loopback, with a push service that records each push in place
// of the network. The caller stops it before it removes the store's folder.
export async function startNotifiedJourney(plan: NotifiedJourneyPlan) {
  const stack = new AsyncDisposableStack();

  try {
    const io = { clock: plan.clock, ids: systemIDs, log: throwHookFailure };
    const posted: PostedPush[] = [];

    const network: Network = {
      localOrigins: new Set(),
      fetch: (pass, url, init) => {
        checkNetworkPass(pass, url);

        posted.push({
          url,
          body: init?.body instanceof Uint8Array ? init.body : new Uint8Array(),
        });

        return Promise.resolve(new Response(null, { status: 201 }));
      },
      connect: () => Promise.reject(new Error('the test opens no socket')),
    };

    const served = await serveStarting({
      ...io,
      listen: { hostname: '127.0.0.1', port: 0 },
      webDir: plan.webDir,
      socketPath: readSocketPath(plan.store.dataPath),
    });

    invariant(served.kind === 'serving', `it did not serve: ${JSON.stringify(served)}`);

    const listening = served.listening;

    stack.defer(async () => {
      listening.endRequests();

      await listening.stop();
    });

    const url = `http://localhost:${String(listening.port)}`;
    const live = createLiveFeeds(io);

    if (plan.model !== undefined) {
      await connectStoredModels(plan.store, plan.model, plan.clock.now());
    }

    const started = await startTestNixie({
      config: { ...plan.store, homeZone: 'UTC' },
      network: buildStandInNetwork(network, plan.standIns ?? {}),
      deps: {
        ...io,
        origin: url,
        live,
        readLastShownAtMs: live.readLastShownAtMs,
        ...(plan.model === undefined ? {} : { model: plan.model }),
      },
    });

    invariant(started.kind === 'started', `the start ended ${JSON.stringify(started)}`);

    const nixie = started.nixie;

    stack.defer(async () => {
      await nixie.stop({ graceMs: 0 });
    });

    const commands = openHostCommands(nixie, () =>
      Promise.reject(new Error('this nixie takes no backup')),
    );

    listening.attach({
      web: serveWeb(nixie, { clock: plan.clock, log: nixie.log, live }),
      health: nixie.health.status,
      commands,
    });

    const conversation = nixie.host.capability(getTestAgent(nixie), ['rules.propose-mandate'], {
      cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }],
    });

    return {
      url,
      posted,
      issueCode: async (): Promise<string> => {
        const issued = await commands.issueCode();

        return issued.code;
      },

      // Has the conversation propose a rule, whose card takes a tap, so it alerts.
      raiseCard: async (): Promise<void> => {
        const asked = await conversation.act('rules.propose-mandate', {
          title: 'Garden notes',
          rules: [{ ruling: 'allow', effects: ['notebook.write'] }],
        });

        invariant(asked.kind === 'asked', `the proposal ended ${asked.kind}`);
      },

      // When a page last said that it is on screen, or null.
      readLastShownAtMs: () => live.readLastShownAtMs(),
      stop: () => stack.disposeAsync(),
    };
  } catch (error) {
    await stack.disposeAsync();

    throw error;
  }
}
