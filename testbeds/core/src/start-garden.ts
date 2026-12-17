import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { install, start } from '@heynixie/core';
import type {
  Actor,
  AnyFeature,
  CallResult,
  Clock,
  Installed,
  Policy,
  Running,
  Started,
  Store,
} from '@heynixie/core';
import { stageImport } from '@heynixie/core/import';
import type { StagedImport } from '@heynixie/core/import';
import { openEventLog, openLocalKeyRing } from '@heynixie/events';
import type { JsonObject } from '@heynixie/events';
import { seedDamagedPayload, seedStaleProjections } from '@heynixie/events/test-utils';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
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
    remove: () => {
      rmSync(folder, { recursive: true, force: true });
    },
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

// Removes one event's row from the log, as a bad restore of the store could.
export function dropGardenEvent(place: GardenPlace, eventID: string): void {
  const store = openGardenStore(place);

  try {
    store.transaction((sql) => sql.run('DELETE FROM events_log WHERE event_id = ?', eventID));
  } finally {
    store.close();
  }
}

// Opens any event's payload straight from the log, core's own events too, for a test that checks
// what core sealed.
export function readSealedPayload(place: GardenPlace, eventID: string): JsonObject | null {
  const store = openGardenStore(place);
  const log = openEventLog({ keyRing: openLocalKeyRing(place.rootKey), projections: [] });

  try {
    return store.transaction((sql) => {
      const read = log.readPayload(sql, eventID);

      return read.kind === 'present' ? read.payload : null;
    });
  } finally {
    store.close();
  }
}

// Stages an import of the garden into a fresh store. The caller closes the store.
export function stageGardenImport(place: GardenPlace): { store: Store; staged: StagedImport } {
  const store = openGardenStore(place);

  const staged = stageImport({
    store,
    keyRing: openLocalKeyRing(place.rootKey),
    features: [garden()],
    clock: systemClock,
  });

  if (staged.kind !== 'staged') {
    store.close();
    throw new Error(`stage refused: ${staged.reason}`);
  }

  return { store, staged };
}

// Installs while another installer finishes first: once install's own transaction has made core's
// tables, a racing installer's row appears in them, as a second process that committed would leave.
export function installGardenAgainstRacer(place: GardenPlace, clock: Clock): Installed {
  const store = openGardenStore(place);
  let raced = false;

  const racing: Store = {
    ...store,
    readCatalog: (sql) => {
      const catalog = store.readCatalog(sql);

      if (!raced && catalog.some((entry) => entry.name === 'core_installation')) {
        raced = true;

        sql.run(
          "INSERT INTO core_installation (singleton, installation_id, created_at_ms, activated_at_ms) VALUES (1, 'the-racing-installation', 1, 1)",
        );
      }

      return catalog;
    },
  };

  try {
    return install(
      { store: racing, keyRing: openLocalKeyRing(place.rootKey), features: [garden()], clock },
      [{ role: 'owner' }],
    );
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

export interface PrepareGate {
  // the crops each prepare got, in order
  readonly crops: string[];

  // one per prepare still waiting; resolve it to let that prepare finish
  readonly waiting: PromiseWithResolvers<string>[];
  readonly preparer: (crop: string) => Promise<string>;
}

// A garden.sow-prepared preparer that waits until the test lets each call through.
export function createPrepareGate(): PrepareGate {
  const crops: string[] = [];
  const waiting: PromiseWithResolvers<string>[] = [];

  return {
    crops,
    waiting,
    preparer: (crop) => {
      crops.push(crop);

      const gate = Promise.withResolvers<string>();

      waiting.push(gate);

      return gate.promise;
    },
  };
}

// Sows a crop as the owner and gives its packet ID, for a test that needs a packet to start from.
export async function sowGardenPacket(
  running: Running<GardenOperations>,
  owner: Actor,
  crop: string,
): Promise<string> {
  const sown = await running.client(owner, ['garden.sow']).call('garden.sow', { crop });

  if (sown.kind !== 'done') {
    throw new Error(`the sow answered ${sown.kind}`);
  }

  return sown.value.packetID;
}

// The hold ID of a call the policy held, for a test that settles it.
export function requireHoldID(result: CallResult<unknown>): string {
  if (result.kind !== 'held') {
    throw new Error(`the call answered ${result.kind}, not held`);
  }

  return result.holdID;
}

// The value of a call that ran, for a test that builds on it.
export function requireDone<Output>(result: CallResult<Output>): Output {
  if (result.kind !== 'done') {
    throw new Error(`the call answered ${result.kind}, not done`);
  }

  return result.value;
}
