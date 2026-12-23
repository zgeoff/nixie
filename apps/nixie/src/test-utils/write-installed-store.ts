import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { installNixieHost } from '../start/install-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';

export interface InstalledStore {
  readonly dataPath: string;
  readonly rootKeyPath: string;
}

interface StoreTemplate {
  readonly data: Uint8Array;
  readonly rootKey: Uint8Array;
}

// One installed template per install time and root key, built once per test process and kept as
// bytes. Concurrent callers share one build.
const templates = new Map<string, Promise<StoreTemplate>>();

// The key of every store whose caller gives none.
const processRootKey = crypto.getRandomValues(new Uint8Array(32));

// Before any test's first read of the system clock, so no test starts a store installed after it.
const processStartedAtMs = Math.floor(performance.timeOrigin);

// Writes a store installed at installedAtMs, and its root key, into folder. Every store a process
// writes for one time and key is a copy of one real install, so they share the root key, the installation
// ID and the actor IDs: a test that needs two installs to differ runs the install itself.
export async function writeInstalledStore(
  folder: string,
  installedAtMs: number = processStartedAtMs,
  rootKey: Uint8Array = processRootKey,
): Promise<InstalledStore> {
  const templateKey = `${installedAtMs}/${rootKey.toHex()}`;

  const template = await (templates.get(templateKey) ??
    createSharedTemplate(templateKey, installedAtMs, rootKey));

  const store = getStorePaths(folder);

  await writeFile(store.rootKeyPath, template.rootKey, { mode: 0o600 });
  await writeFile(store.dataPath, template.data, { mode: 0o600, flag: 'wx' });

  return store;
}

function createSharedTemplate(
  templateKey: string,
  installedAtMs: number,
  rootKey: Uint8Array,
): Promise<StoreTemplate> {
  const building = createTemplate(installedAtMs, rootKey);

  templates.set(templateKey, building);

  return building;
}

async function createTemplate(installedAtMs: number, rootKey: Uint8Array): Promise<StoreTemplate> {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-installed-'));

  try {
    const store = getStorePaths(folder);

    await writeFile(store.rootKeyPath, rootKey, { mode: 0o600 });

    const installed = await installNixieHost(
      { ...store, zone: 'UTC' },
      {
        clock: { now: () => installedAtMs, sleep: systemClock.sleep },
        ids: systemIDs,
        onCommitHookError: throwCommitHookError,
      },
    );

    invariant(
      installed.kind === 'installed',
      `the install was refused: ${JSON.stringify(installed)}`,
    );

    // A write-ahead log left beside the data file holds commits the copied file would miss.
    invariant(!existsSync(`${store.dataPath}-wal`), 'the install left a write-ahead log');

    return { data: await readFile(store.dataPath), rootKey };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

function getStorePaths(folder: string): InstalledStore {
  return { dataPath: join(folder, 'nixie.db'), rootKeyPath: join(folder, 'root.key') };
}

function throwCommitHookError(error: unknown): never {
  throw error;
}
