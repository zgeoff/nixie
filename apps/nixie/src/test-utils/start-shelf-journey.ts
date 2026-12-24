import { createLiveFeeds } from '@heynixie/http-surface';
import { readSocketPath, serveStarting } from '@heynixie/local-server';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import type { Clock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { openHostCommands } from '../host/open-host-commands.ts';
import { serveWeb } from '../serve/serve-web.ts';
import { systemIDs } from '../start/system-ids.ts';
import { startTestNixie } from '../start/test-utils/start-test-nixie.ts';
import { buildShelfFeature } from './build-shelf-feature.ts';
import type { InstalledStore } from './write-installed-store.ts';

export interface ShelfJourneyPlan {
  readonly store: InstalledStore;
  readonly clock: Clock;

  // The web client's build. null serves the API alone.
  readonly webDir: string | null;
}

// Serves the standard distribution on loopback with a feature that keeps passwords. The caller
// stops it before it removes the store's folder.
export async function startShelfJourney(plan: ShelfJourneyPlan) {
  const stack = new AsyncDisposableStack();

  try {
    const io = { clock: plan.clock, ids: systemIDs, log: throwHookFailure };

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

    // Built with the plan of the nixie that it goes into.
    const built: { shelf: ReturnType<typeof buildShelfFeature> | null } = { shelf: null };

    const started = await startTestNixie({
      config: { ...plan.store, homeZone: 'UTC' },
      deps: { ...io, origin: url },
      add: (vault) => {
        const shelf = buildShelfFeature(vault);

        built.shelf = shelf;

        return { features: [shelf.feature], rows: { 'shelf.lock': ['you'] } };
      },
    });

    invariant(started.kind === 'started', `the start ended ${JSON.stringify(started)}`);

    const nixie = started.nixie;
    const shelf = built.shelf;

    invariant(shelf !== null, 'the start built the shelf');

    stack.defer(async () => {
      await nixie.stop({ graceMs: 0 });
    });

    const commands = openHostCommands(nixie, () =>
      Promise.reject(new Error('the shelf takes no backup')),
    );

    listening.attach({
      web: serveWeb(nixie, { clock: plan.clock, log: nixie.log, live: createLiveFeeds(io) }),
      health: nixie.health.status,
      commands,
    });

    return {
      url,
      nixie,

      // How many passkeys still sign in, and how many copies of the lock's key they hold.
      readPasskeysLeft: async () => {
        const listed = await nixie.you.act('devices.list-passkeys', {});

        invariant(listed.kind === 'done', `the list ended ${JSON.stringify(listed)}`);

        const lock = await nixie.tapKeys.readCopies();

        return {
          live: listed.value.filter((passkey) => passkey.endedAtMs === null).length,
          copies: lock?.copies.length ?? 0,
        };
      },
      issueCode: async (): Promise<string> => {
        const issued = await commands.issueCode();

        return issued.code;
      },

      // Keeps a password as the shelf's, and returns its ref.
      keep: (value: string): Promise<string> =>
        nixie.host.writePorts((wired) => shelf.keep(wired, value)),

      // Locks a password as you do, and returns its lock.
      lock: async (ref: string): Promise<void> => {
        const locked = await nixie.you.actByName('shelf.lock', { ref });

        invariant(locked.kind === 'done', `the lock ended ${JSON.stringify(locked)}`);
      },
      stop: () => stack.disposeAsync(),
    };
  } catch (error) {
    await stack.disposeAsync();

    throw error;
  }
}
