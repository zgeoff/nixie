import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { createLiveFeeds } from '@heynixie/http-surface';
import { readSocketPath, serveStarting } from '@heynixie/local-server';
import type { Log } from '@heynixie/logger';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import type { Clock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { openHostCommands } from '../../host/open-host-commands.ts';
import { serveWeb } from '../../serve/serve-web.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { startDesktopNixie } from '../../start/test-utils/start-desktop-nixie.ts';
import { buildScriptedModels } from '../../test-utils/build-scripted-models.ts';
import { connectStoredModels } from '../../test-utils/connect-stored-models.ts';
import { getTestAgent } from '../../test-utils/get-test-agent.ts';
import type { InstalledStore } from '../../test-utils/write-installed-store.ts';

export interface ComputerJourneyPlan {
  readonly store: InstalledStore;
  readonly clock: Clock;

  // The web client's build. null serves the API alone.
  readonly webDir: string | null;

  // What the assistant answers, a turn at a time.
  readonly replies: readonly ScriptedReply[];
}

// Serves the standard distribution on loopback with a desktop in memory. The caller stops it before it
// removes the store's folder.
export async function startComputerJourney(plan: ComputerJourneyPlan) {
  const stack = new AsyncDisposableStack();

  try {
    const logged: string[] = [];

    const log: Log = (event, fields) => {
      logged.push(JSON.stringify([event, fields]));

      throwHookFailure(event, fields);
    };

    const io = { clock: plan.clock, ids: systemIDs, log };
    const scripted = buildScriptedProvider(plan.replies);

    const served = await serveStarting({
      ...io,
      listen: { hostname: '127.0.0.1', port: 0 },
      webDir: plan.webDir,
      socketPath: readSocketPath(plan.store.dataPath),
    });

    invariant(served.kind === 'serving', `it did not serve: ${JSON.stringify(served)}`);

    const listening = served.listening;

    stack.defer(listening.stop);

    const url = `http://localhost:${String(listening.port)}`;
    const models = buildScriptedModels();

    await connectStoredModels(plan.store, models, plan.clock.now());

    const started = await startDesktopNixie(stack, {
      config: { ...plan.store, homeZone: 'UTC' },
      deps: {
        ...io,
        origin: url,
        model: { ...models, harness: () => scripted.provider },
      },
    });

    const nixie = started.nixie;

    stack.defer(listening.endRequests);

    const commands = openHostCommands(nixie, () =>
      Promise.reject(new Error('the journey takes no backup')),
    );

    listening.attach({
      web: serveWeb(nixie, { clock: plan.clock, log: nixie.log, live: createLiveFeeds(io) }),
      health: nixie.health.status,
      commands,
    });

    return {
      url,
      nixie,
      desktop: started.desktop,
      scripted,

      // Each line that nixie logged.
      logged,

      // The assistant in the conversation.
      assistant: nixie.host.capability(
        getTestAgent(nixie),
        [
          'computer.browser-open',
          'computer.browser-click',
          'computer.screenshot',
          'computer.screen-click',
          'computer.screen-type',
          'computer.hand-over',
          'computer.cancel-hand-over',
          'places.block',
        ],
        { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] },
      ),
      issueCode: async (): Promise<string> => {
        const issued = await commands.issueCode();

        return issued.code;
      },
      stop: () => stack.disposeAsync(),
    };
  } catch (error) {
    await stack.disposeAsync();

    throw error;
  }
}
