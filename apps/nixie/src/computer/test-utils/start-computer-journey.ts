import { setImmediate } from 'node:timers/promises';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import type { ScriptedReply } from '@heynixie/agent/test-utils';
import { createFakeDesktop } from '@heynixie/computer/test-utils';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { createLiveFeeds } from '@heynixie/http-surface';
import { readSocketPath, serveStarting } from '@heynixie/local-server';
import type { Log } from '@heynixie/logger';
import { createFakeProxies } from '@heynixie/sandboxes/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import type { Clock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { openHostCommands } from '../../host/open-host-commands.ts';
import { serveWeb } from '../../serve/serve-web.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { startTestNixie } from '../../start/test-utils/start-test-nixie.ts';
import { buildScriptedModels } from '../../test-utils/build-scripted-models.ts';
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

    const desktop = await createFakeDesktop();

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

    const started = await startTestNixie({
      guestProxies: createFakeProxies().guestProxies,
      config: { ...plan.store, homeZone: 'UTC' },
      deps: {
        ...io,
        origin: url,
        model: { ...buildScriptedModels(), harness: () => scripted.provider },
        computer: { runtime: desktop.runtime, image: 'computer:1' },
      },
    });

    invariant(started.kind === 'started', `the start ended ${JSON.stringify(started)}`);

    const nixie = started.nixie;

    stack.defer(async () => {
      // The last action can still have a stay-awake connection opening in the microtask queue.
      await setImmediate();

      // Ending the streams queues the sandbox release. Its inline store reads finish in microtasks.
      desktop.end();

      await setImmediate();

      await nixie.stop({ graceMs: 0 });
    });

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
      desktop,
      scripted,

      // Each line that nixie logged.
      logged,

      // The assistant in the conversation.
      assistant: nixie.host.capability(
        nixie.actors.assistant,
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
