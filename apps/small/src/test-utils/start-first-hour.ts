import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildScriptedProvider } from '@heynixie/agent/test-utils';
import { clientHeaderName } from '@heynixie/contract';
import { createTestIDs, manualClock } from '@heynixie/kernel/test-utils';
import { readSocketPath, serveStarting } from '@heynixie/local-server';
import { openNetwork } from '@heynixie/network';
import { startProcessSandboxes } from '@heynixie/sandbox/test-utils';
import { createScriptProcess } from '@heynixie/script-process';
import { readScriptGuest } from '@heynixie/script-process/test-utils';
import { openInstalledStore, restoreBackup, writeBackup } from '@heynixie/store-sqlite';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { SmallModel } from '../build-small.ts';
import { ROLES } from '../constants.ts';
import { installSmall } from '../install-small.ts';
import { listSmallFeatures } from '../list-small-features.ts';
import { serveSmall } from '../serve-small.ts';
import { startSmall } from '../start-small.ts';
import { buildSmallClient } from './build-small-client.ts';
import { startCarrier } from './start-carrier.ts';

const CARRIER_KEY = 'key-foxglove-4821';

// The small distribution on an empty folder, served on a free port, with a model that answers from a
// script, a carrier, and the program that replays scripts. The carrier, the model and the folder
// outlive each start, as they do outside a test. Disposing of it stops it all.
export async function startFirstHour(startMs: number) {
  const stack = new AsyncDisposableStack();

  const folder = mkdtempSync(join(tmpdir(), 'small-first-hour-'));

  stack.defer(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  try {
    const files = { dataPath: join(folder, 'small.db'), rootKeyPath: join(folder, 'root.key') };

    writeFileSync(files.rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));

    const carrier = startCarrier(CARRIER_KEY);

    stack.defer(() => carrier.dispose());

    const scripted = buildScriptedProvider();

    const guestScript = await readScriptGuest();

    const clock = manualClock(startMs);
    const lines: string[] = [];

    // Its sandboxes outlive a start, and the folder takes them with it.
    const runtime = startProcessSandboxes(folder);

    const io = {
      clock,
      ids: createTestIDs(),
      log: (...line: Parameters<typeof throwHookFailure>) => {
        lines.push(JSON.stringify(line));

        throwHookFailure(...line);
      },
    };

    const buildModel = (): SmallModel => ({
      chosen: {
        kind: 'ready',
        provider: 'shed',
        choice: { provider: 'shed', model: 'orchard', effort: 'medium' },
        model: 'orchard',
        contextWindow: 200_000,
        profile: null,
        reaches: [],
        send: () => Promise.reject(new Error('the scripted model sends nothing')),
      },
      harness: () => scripted.provider,
      runtime,

      // A replay takes real time, whatever the hour of the test is.
      scripts: createScriptProcess({ image: 'guest:1', guestScript, clock: systemClock }),
    });

    const buildParts = (origin: string | null) => ({
      ...io,
      files,
      homeZone: 'UTC',
      origin,
      model: buildModel(),
      network: openNetwork({
        hostAddresses: [],
        deniedRanges: [],
        localOrigins: [carrier.origin],
        resolveHost: () => Promise.reject(new Error('the hour looks up no name')),
      }),
    });

    const installed = await installSmall(buildParts(null));

    invariant(installed.kind === 'installed', `the install ended ${JSON.stringify(installed)}`);

    const start = async () => {
      const served = await serveStarting({
        listen: { hostname: '127.0.0.1', port: 0 },
        webDir: null,
        socketPath: readSocketPath(files.dataPath),
        ...io,
      });

      invariant(served.kind === 'serving', `it did not serve: ${JSON.stringify(served)}`);

      const listening = served.listening;
      const origin = `http://127.0.0.1:${String(listening.port)}`;

      const small = await startSmall(buildParts(origin));

      invariant(small.kind === 'started', () => `the start ended ${JSON.stringify(small)}`);

      listening.attach({
        web: serveSmall(small, io),
        health: small.health.status,
        commands: {
          readHealth: small.health.readReport,
          issueCode: () => Promise.reject(new Error('the hour runs no host command')),
        },
      });

      return { small, listening, origin };
    };

    const current = { run: await start(), token: '' };

    const stop = async (): Promise<void> => {
      current.run.listening.endRequests();

      await current.run.small.host.stop({ graceMs: 0 });
      await current.run.listening.stop();
    };

    stack.defer(stop);

    const openClient = () =>
      buildSmallClient({
        baseURL: current.run.origin,
        fetch: (url, init) => fetch(url, init),
        headers: {
          [clientHeaderName]: 'test',
          ...(current.token === '' ? {} : { authorization: `Bearer ${current.token}` }),
        },
      });

    return {
      carrier,
      carrierKey: CARRIER_KEY,
      clock,
      lines,
      model: scripted,

      // Whether a file that nixie wrote, such as its store or a backup, holds the key in the open.
      readIsKeyOnDisk: () =>
        readdirSync(folder, { recursive: true, withFileTypes: true }).some(
          (entry) =>
            entry.isFile() &&
            readFileSync(join(entry.parentPath, entry.name)).includes(CARRIER_KEY),
        ),

      // Your browser, on the session that signed in last.
      openClient,

      // Signs a device in with a code from the host.
      signIn: async (deviceName: string): Promise<void> => {
        const small = current.run.small;

        const hostCommands = small.host.capability(
          small.actors.host,
          small.capabilities.for('host'),
        );

        const issued = await hostCommands.act('devices.issue-operator-code', {});

        invariant(issued.kind === 'done', `the code ended ${issued.kind}`);

        current.token = '';

        const enrolled = await openClient().session.enrol({
          clientActionID: `sign in ${deviceName}`,
          code: issued.value.code,
          deviceName,
          tokenDelivery: 'bearer',
        });

        invariant(enrolled.token !== undefined, 'the sign-in gave no token');

        current.token = enrolled.token;
      },

      // Connects the carrier with its key.
      connectCarrier: async (): Promise<void> => {
        const connected = await openClient().act(
          'parcels.connect',
          { carrier: carrier.origin, key: CARRIER_KEY },
          { clientActionID: 'connect the carrier' },
        );

        invariant(connected.kind === 'done', `the connect ended ${JSON.stringify(connected)}`);
      },

      // Stops it in the middle of whatever it does, and starts it again on the same folder.
      restart: async (): Promise<void> => {
        await stop();

        current.run = await start();
      },

      // Stops it, backs its store up, restores that backup over the store, and starts it again.
      restoreBackup: async (): Promise<void> => {
        await stop();

        const saved = join(folder, 'saved');
        const features = listSmallFeatures(buildParts(null));

        const opened = await openInstalledStore(files, { ...io, features, roles: ROLES });

        invariant(opened.kind === 'opened', 'the store of the hour did not open');

        const written = await writeBackup(opened.store, {
          ...io,
          folder: saved,
          dataPath: files.dataPath,
          filesDir: null,
          listKeptFiles: () => Promise.resolve([]),
        });

        await opened.store.close();

        invariant(written.kind === 'written', () => `not backed up: ${JSON.stringify(written)}`);

        const restored = await restoreBackup({
          ...io,
          features,
          roles: ROLES,
          from: saved,
          dataPath: files.dataPath,
          filesDir: null,
          rootKeyPath: files.rootKeyPath,
          listKeptFiles: () => Promise.resolve([]),
          isConfirmed: true,
          warn: () => {},
        });

        invariant(restored.kind === 'restored', `the restore ended ${JSON.stringify(restored)}`);

        current.run = await start();
      },
      dispose: () => stack.disposeAsync(),
    };
  } catch (error) {
    await stack.disposeAsync();

    throw error;
  }
}
