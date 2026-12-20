import { existsSync, writeSync } from 'node:fs';
import { openLocalKeyRing } from '@heynixie/events';
import { allowAll, defineFeature, startHost } from '@heynixie/kernel';
import type { Guest, SandboxRuntime } from '@heynixie/sandbox';
import { startDockerRuntime } from '@heynixie/sandbox-docker';
import { readRelayScript } from '@heynixie/sandbox-docker/test-utils';
import { buildImpPort, startImpRuntime } from '@heynixie/sandbox-imp';
import { sandboxes } from '@heynixie/sandboxes';
import type { Store } from '@heynixie/storage';
import { buildOwner } from '@heynixie/storage';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { systemIDs } from '../../start/system-ids.ts';

// The points of an image change at which a test kills the process: before the old sandbox wakes,
// before and after the new one is made, once the files are carried, and before and after the old
// one goes.
export const CUT_POINTS = ['open', 'create', 'created', 'carried', 'destroy', 'destroyed'] as const;

export type CutPoint = (typeof CUT_POINTS)[number];

// The file the desk's carry-over keeps.
const PROFILE_PATH = '/tmp/profile';

// One key for every process a test starts, so each opens the same log.
const ROOT_KEY = Uint8Array.from({ length: 32 }, (_, index) => index + 41);

export const RUNTIME_NAMES = ['docker', 'imp'] as const;

export type RuntimeName = (typeof RUNTIME_NAMES)[number];

// A host on a SQLite file with the sandboxes service on the named runtime and one persistent desk.
// It prints each sandbox ID the runtime is asked to make, so a test finds its sandboxes after a
// kill.
export async function startSandboxesHost(
  runtimeName: RuntimeName,
  dataPath: string,
  image: string,
  cutAt: CutPoint | null,
) {
  const mode = existsSync(dataPath) ? 'start' : 'install';

  const opened = await openSqliteStore(dataPath, {
    onCommitHookError: (error) => {
      console.error(error);
    },
  });

  invariant(opened.kind === 'opened', `the store did not open: ${opened.kind}`);

  const reach = (point: CutPoint): void => {
    if (point === cutAt) {
      process.kill(process.pid, 'SIGKILL');
    }
  };

  const desk = sandboxes.persistent({
    name: 'desk',
    image,

    // impd refuses a disk smaller than the image's filesystem, which is 4 GiB for its base image
    limits: { vcpus: 1, memoryMiB: 512, diskMiB: 4096 },
    carryOver: async (from: Guest, to: Guest) => {
      const files = await from.copyOut([PROFILE_PATH]);

      await to.copyIn(files);

      reach('carried');
    },
  });

  const kit = defineFeature<object>()({
    name: 'studio',
    subjects: {},
    migrations: [],
    uses: { desk },
  });

  const runtime = await startRuntime(runtimeName);

  const started = await startHost(
    {
      store: opened.store,
      keyRing: openLocalKeyRing(ROOT_KEY),
      clock: systemClock,
      ids: systemIDs,
      features: [kit.feature({ operations: {} })],
      services: [
        sandboxes.create({
          runtime: cutRuntime(runtime, reach),
          onFailure: (failure) => {
            console.error(failure);
          },
        }),
      ],
      policy: allowAll,
      policyTimeoutMs: 5000,
      actors: [{ role: 'owner', label: 'Owner' }],
      outbox: { get: () => () => Promise.resolve({ kind: 'delivered' }) },
      coreSubjects: [],
      bind: () => {},
    },
    { mode },
  );

  invariant(started.kind === 'started', `the host did not start: ${JSON.stringify(started)}`);

  return {
    stop: () => started.host.stop(),
    writeProfile: async (text: string) => {
      const box = await desk.open('main');

      await box.copyIn([{ path: PROFILE_PATH, content: new TextEncoder().encode(text) }]);
      await box.close();
    },
    readProfile: async () => {
      const box = await desk.open('main');
      const [file] = await box.copyOut([PROFILE_PATH]);

      await box.close();

      return new TextDecoder().decode(file?.content);
    },
    readNotes: () => readNotes(opened.store),
  };
}

// Docker on the test host, or the real impd that the imp lane names.
function startRuntime(runtimeName: RuntimeName): Promise<SandboxRuntime> {
  return match(runtimeName)
    .with('docker', async () =>
      startDockerRuntime({ dockerPath: 'docker', relayScript: await readRelayScript() }),
    )
    .with('imp', () =>
      startImpRuntime({
        port: buildImpPort({
          url: process.env['NIXIE_IMP_TEST_URL'] ?? '',
          token: process.env['NIXIE_IMP_TEST_TOKEN'] ?? '',
        }),
      }),
    )
    .exhaustive();
}

// Kills the process at the point a test armed, and writes each ID the runtime is asked to make.
function cutRuntime(runtime: SandboxRuntime, reach: (point: CutPoint) => void): SandboxRuntime {
  return {
    ...runtime,
    open: (id, spec, answer) => {
      reach('open');

      return runtime.open(id, spec, answer);
    },
    create: async (id, spec, answer) => {
      writeSync(1, `${JSON.stringify({ made: id })}\n`);
      reach('create');

      const guest = await runtime.create(id, spec, answer);

      reach('created');

      return guest;
    },
    destroy: async (id) => {
      reach('destroy');

      await runtime.destroy(id);

      reach('destroyed');
    },
  };
}

interface SandboxTables {
  readonly sandboxes_sandboxes: {
    readonly kind: string;
    readonly state: string;
  };
}

// Reads the service's own rows, so a test sees what it noted apart from the containers.
const SANDBOXES_VIEW = buildOwner<SandboxTables>('sandboxes', []);

async function readNotes(store: Store): Promise<readonly string[]> {
  const rows = await store.withReadTransaction((tx) =>
    SANDBOXES_VIEW.toTables(tx)
      .selectFrom('sandboxes_sandboxes')
      .select(['kind', 'state'])
      .orderBy('kind')
      .execute(),
  );

  return rows.map((row) => `${row.kind} ${row.state}`);
}
