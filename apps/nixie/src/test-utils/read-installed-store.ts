import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { createNixieInstallation } from '../start/install-nixie-host.ts';
import { systemIDs } from '../start/system-ids.ts';
import { openNewInlineStore } from './open-new-inline-store.ts';

export interface InstalledStoreBytes {
  readonly data: Uint8Array;
  readonly rootKey: Uint8Array;
}

// One installed template per install time and root key, built once per test process and kept as
// bytes. Concurrent callers share one build.
const templates = new Map<string, Promise<InstalledStoreBytes>>();

// The key of every store whose caller gives none.
const processRootKey = crypto.getRandomValues(new Uint8Array(32));

// Before any test's first read of the system clock, so no test starts a store installed after it.
const processStartedAtMs = Math.floor(performance.timeOrigin);

// Prepare the default install while test files load, before the first test's budget starts. A
// process's first install grows it by about 90 MiB, which later installs reuse, so a test that
// paid for it could grow past rig's memory limit.
await readInstalledStore();

// The bytes of a store installed at installedAtMs, and of its root key. A test file that awaits this
// while it loads keeps the install out of the time of whichever test starts nixie first.
export function readInstalledStore(
  installedAtMs: number = processStartedAtMs,
  rootKey: Uint8Array = processRootKey,
): Promise<InstalledStoreBytes> {
  const templateKey = `${installedAtMs}/${rootKey.toHex()}`;

  return templates.get(templateKey) ?? createSharedTemplate(templateKey, installedAtMs, rootKey);
}

function createSharedTemplate(
  templateKey: string,
  installedAtMs: number,
  rootKey: Uint8Array,
): Promise<InstalledStoreBytes> {
  const building = createTemplate(installedAtMs, rootKey);

  templates.set(templateKey, building);

  return building;
}

async function createTemplate(
  installedAtMs: number,
  rootKey: Uint8Array,
): Promise<InstalledStoreBytes> {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-installed-'));

  try {
    const store = { dataPath: join(folder, 'nixie.db'), rootKeyPath: join(folder, 'root.key') };

    await writeFile(store.rootKeyPath, rootKey, { mode: 0o600 });

    const opened = await openNewInlineStore(store, { log: throwHookFailure });

    const installed = await createNixieInstallation(opened.store, opened.keyRing, {
      homeZone: 'UTC',
      clock: { now: () => installedAtMs, sleep: systemClock.sleep },
      ids: systemIDs,
      log: throwHookFailure,
      mountedSecrets: new Set(opened.rootKeyTexts),
    });

    invariant(
      installed.kind === 'created',
      () => `the install was refused: ${JSON.stringify(installed)}`,
    );

    // A write-ahead log left beside the data file holds commits the copied file would miss.
    invariant(!existsSync(`${store.dataPath}-wal`), 'the install left a write-ahead log');

    return { data: await readFile(store.dataPath), rootKey };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
