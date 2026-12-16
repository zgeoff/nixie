import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { install, start } from '@heynixie/core';
import type { Actor, EventEnvelope, InputOf, OutputOf, Store } from '@heynixie/core';
import type { ManualClock } from '@heynixie/core/test-utils';
import { devices } from '@heynixie/devices';
import type { DeviceOperations } from '@heynixie/devices';
import { openLocalKeyRing } from '@heynixie/events';
import { seedStaleProjections } from '@heynixie/events/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';

const GRANTS = [
  'devices.issue-code',
  'devices.issue-first-code',
  'devices.issue-operator-code',
  'devices.enrol',
  'devices.check',
  'devices.list',
  'devices.revoke',
  'devices.sign-out',
] as const satisfies readonly (keyof DeviceOperations)[];

type Grant = (typeof GRANTS)[number];

interface DevicePlan {
  readonly dataPath: string;
  readonly keyRing: ReturnType<typeof openLocalKeyRing>;
  readonly clock: ManualClock;
}

// The devices feature alone, installed and started as the distribution does, on a SQLite file in a
// fresh temp folder.
export async function startDevices(clock: ManualClock) {
  const folder = mkdtempSync(join(tmpdir(), 'devices-testbed-'));

  const plan: DevicePlan = {
    dataPath: join(folder, 'nixie.db'),
    keyRing: openLocalKeyRing(crypto.getRandomValues(new Uint8Array(32))),
    clock,
  };

  const owner = installDevices(plan);

  let running = await openRunning(plan);

  const call = async <Name extends Grant>(
    name: Name,
    input: InputOf<DeviceOperations[Name]>,
  ): Promise<OutputOf<DeviceOperations[Name]>> => {
    const result = await running.client(owner, GRANTS).call(name, input);

    if (result.kind !== 'done') {
      throw new Error(`${name} ended ${JSON.stringify(result)}`);
    }

    return result.value;
  };

  // Each helper throws unless the call ends as the happy path, so a test reads only what it checks.
  const issueFirstCode = async (): Promise<string> => {
    const issued = await call('devices.issue-first-code', {});

    if (issued.kind !== 'issued') {
      throw new Error('the install already has a live session');
    }

    return issued.code;
  };

  const enrol = async (input: InputOf<DeviceOperations['devices.enrol']>) => {
    const enrolled = await call('devices.enrol', input);

    if (enrolled.kind !== 'enrolled') {
      throw new Error(`devices.enrol ended ${enrolled.kind}`);
    }

    return enrolled;
  };

  const issueCode = async (input: InputOf<DeviceOperations['devices.issue-code']>) => {
    const issued = await call('devices.issue-code', input);

    if (issued.kind !== 'issued') {
      throw new Error(`devices.issue-code ended ${issued.kind}`);
    }

    return issued;
  };

  return {
    call,
    issueFirstCode,
    enrol,
    issueCode,

    // Enrols a first device from the operator's code, as a fresh install does.
    enrolFirst: async (deviceName = 'Hallway tablet') =>
      enrol({ clientActionID: `enrol-${deviceName}`, code: await issueFirstCode(), deviceName }),
    readHistory: (): readonly EventEnvelope[] => running.history({ limit: 1000 }),
    restart: async () => {
      await running.stop();

      running = await openRunning(plan);
    },

    // Stops, marks every projection stale, and starts, so start rebuilds each one from the log.
    rebuild: async () => {
      await running.stop();

      const store = openStore(plan.dataPath);

      seedStaleProjections(store);

      store.close();

      running = await openRunning(plan);
    },

    // Every file in the store's folder as text, for a check that some text is absent.
    readStoreText: (): string =>
      readdirSync(folder)
        .map((name) => readFileSync(join(folder, name)).toString('latin1'))
        .join(''),
    stop: async () => {
      await running.stop();

      rmSync(folder, { recursive: true, force: true });
    },
  };
}

function installDevices(plan: DevicePlan): Actor {
  const store = openStore(plan.dataPath);

  const installed = install(
    { store, keyRing: plan.keyRing, clock: plan.clock, features: [devices()] },
    [{ role: 'owner' }],
  );

  store.close();

  if (installed.kind !== 'installed') {
    throw new Error(`install refused: ${installed.reason}: ${installed.detail}`);
  }

  const [owner] = installed.actors;

  if (owner === undefined) {
    throw new Error('install made no owner');
  }

  return owner;
}

function openStore(dataPath: string): Store {
  const opened = openSqliteStore(dataPath);

  if (opened.kind !== 'opened') {
    throw new Error(`store at ${dataPath} did not open: ${opened.kind}`);
  }

  return opened.store;
}

async function openRunning(plan: DevicePlan) {
  const started = await start(async (scope) => ({
    store: await scope.open('store', () => openStore(plan.dataPath)),
    keyRing: plan.keyRing,
    clock: plan.clock,
    features: [devices()],
    policy: Object.fromEntries(GRANTS.map((name) => [name, allowCall])),
  }));

  if (started.kind !== 'running') {
    throw new Error(`start failed at ${started.step}: ${started.error}`);
  }

  return started;
}

function allowCall() {
  return { kind: 'allow' } as const;
}
