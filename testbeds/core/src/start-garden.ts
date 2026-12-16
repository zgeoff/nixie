import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { install, start } from '@heynixie/core';
import type {
  Actor,
  AnyFeature,
  Clock,
  Installed,
  Policy,
  Running,
  Started,
  Store,
} from '@heynixie/core';
import { openLocalKeyRing } from '@heynixie/events';
import { seedDamagedPayload, seedStaleProjections } from '@heynixie/events/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { garden } from './garden.ts';
import type { GardenOperations, GardenOptions } from './garden.ts';

export interface GardenPlace {
  readonly dataPath: string;
  readonly rootKey: Uint8Array;
  readonly remove: () => void;
}

// A fresh folder and root key for one test. The caller removes the folder when the test ends.
export function createGardenPlace(): GardenPlace {
  const folder = mkdtempSync(join(tmpdir(), 'core-testbed-'));

  return {
    dataPath: join(folder, 'garden.db'),
    rootKey: crypto.getRandomValues(new Uint8Array(32)),
    remove: () => rmSync(folder, { recursive: true, force: true }),
  };
}

export function installGarden(
  place: GardenPlace,
  clock: Clock,
  features: readonly AnyFeature[] = [garden()],
): Installed {
  const opened = openSqliteStore(place.dataPath);

  if (opened.kind !== 'opened') {
    throw new Error(`could not open the store: ${opened.kind}`);
  }

  try {
    return install(
      { store: opened.store, keyRing: openLocalKeyRing(place.rootKey), features, clock },
      [{ role: 'owner' }, { role: 'assistant' }],
    );
  } finally {
    opened.store.close();
  }
}

export interface GardenStart {
  readonly policy: Policy<GardenOperations>;
  readonly clock: Clock;
  readonly options?: GardenOptions;
  readonly rootKey?: Uint8Array;
  readonly policyTimeoutMs?: number;
  readonly stopTimeoutMs?: number;
}

// Leaves the store holding a table and no installation row, as a build of core that migrated before
// it recorded the installation could leave it after a crash.
export function leaveGardenStorePartial(place: GardenPlace): void {
  const store = openGardenStore(place);

  try {
    store.transaction((sql) => sql.run('CREATE TABLE garden_packets (packet_id TEXT PRIMARY KEY)'));
  } finally {
    store.close();
  }
}

// Every row of core's hold tables, for a test that compares live rows with a rebuild.
export function readHoldTables(place: GardenPlace): unknown {
  const store = openGardenStore(place);

  try {
    return store.transaction((sql) => ({
      holds: sql.all('SELECT * FROM core_holds ORDER BY hold_id'),
      settlements: sql.all('SELECT * FROM core_settlements ORDER BY hold_id'),
    }));
  } finally {
    store.close();
  }
}

// Damages one event's sealed payload on disk, as a bad sector would.
export function damageGardenPayload(place: GardenPlace, eventID: string): void {
  const store = openGardenStore(place);

  try {
    seedDamagedPayload(store, eventID);
  } finally {
    store.close();
  }
}

// Leaves every projection due for a rebuild, so the next start replays the log into them.
export function staleGardenProjections(place: GardenPlace): void {
  const store = openGardenStore(place);

  try {
    seedStaleProjections(store);
  } finally {
    store.close();
  }
}

// Loses the owner's actor rows, as a bad restore of the store could.
export function loseGardenOwners(place: GardenPlace): void {
  const store = openGardenStore(place);

  try {
    store.transaction((sql) => sql.run("DELETE FROM core_actors WHERE role = 'owner'"));
  } finally {
    store.close();
  }
}

// Opens the place's store for a test that wires its own start. Only wiring code opens SQLite.
export function openGardenStore(place: GardenPlace): Store {
  const opened = openSqliteStore(place.dataPath);

  if (opened.kind !== 'opened') {
    throw new Error(`could not open the store: ${opened.kind}`);
  }

  return opened.store;
}

// The store's bytes on disk, across the database file and its write-ahead log files, as text a test
// can search for a value that should be gone.
export function readGardenFiles(place: GardenPlace): string {
  return ['', '-wal', '-shm']
    .map((suffix) => `${place.dataPath}${suffix}`)
    .filter((path) => existsSync(path))
    .map((path) => readFileSync(path).toString('latin1'))
    .join('');
}

export function startGarden(
  place: GardenPlace,
  settings: GardenStart,
): Promise<Started<GardenOperations>> {
  return start(async (scope) => {
    const store = await scope.open('store', () => {
      const opened = openSqliteStore(place.dataPath);

      if (opened.kind !== 'opened') {
        throw new Error(`could not open the store: ${opened.kind}`);
      }

      return opened.store;
    });

    return {
      store,
      keyRing: openLocalKeyRing(settings.rootKey ?? place.rootKey),
      features: [garden(settings.options)] as const,
      policy: settings.policy,
      clock: settings.clock,
      ...(settings.policyTimeoutMs === undefined
        ? {}
        : { policyTimeoutMs: settings.policyTimeoutMs }),
      ...(settings.stopTimeoutMs === undefined ? {} : { stopTimeoutMs: settings.stopTimeoutMs }),
    };
  });
}

export interface InstalledGarden {
  readonly installationID: string;
  readonly owner: Actor;
  readonly assistant: Actor;
}

export function installGardenOrThrow(place: GardenPlace, clock: Clock): InstalledGarden {
  const installed = installGarden(place, clock);

  if (installed.kind !== 'installed') {
    throw new Error(`install refused: ${installed.reason}: ${installed.detail}`);
  }

  const [owner, assistant] = installed.actors;

  if (owner === undefined || assistant === undefined) {
    throw new Error('install made too few actors');
  }

  return { installationID: installed.installationID, owner, assistant };
}

export async function startRunningGarden(
  place: GardenPlace,
  settings: GardenStart,
): Promise<Running<GardenOperations>> {
  const started = await startGarden(place, settings);

  if (started.kind === 'failed') {
    throw new Error(`start failed at ${started.step}: ${started.error}`);
  }

  return started;
}
