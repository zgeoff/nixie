import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInstallation } from '@heynixie/kernel';
import { manualClock } from '@heynixie/kernel/test-utils';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import invariant from 'tiny-invariant';
import { STORY_ROOT_KEY, STORY_START_MS } from '../../saved-stores/test-utils/constants.ts';
import type { Nixie } from '../../start/assemble-nixie.ts';
import { NIXIE_ROLES } from '../../start/constants.ts';
import { resolveStagedCreation } from '../../start/resolve-staged-creation.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { openNewInlineStore } from '../open-new-inline-store.ts';
import type { InstalledStore } from '../write-installed-store.ts';
import { buildNixieBeforeAgents } from './build-nixie-before-agents.ts';

// Install while test files load, outside each test's time and memory.
const installed = await createTemplate();

// Writes into folder a fresh install without agents, dated at the time the saved stores' stories
// start, with their key, which is no secret.
export async function writeOldStore(folder: string): Promise<InstalledStore> {
  const store = toStoreFiles(folder);

  await writeFile(store.rootKeyPath, STORY_ROOT_KEY, { mode: 0o600 });
  await writeFile(store.dataPath, installed, { mode: 0o600, flag: 'wx' });

  return store;
}

function toStoreFiles(folder: string): InstalledStore {
  return { dataPath: join(folder, 'nixie.db'), rootKeyPath: join(folder, 'root.key') };
}

async function createTemplate(): Promise<Uint8Array> {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-old-store-'));

  try {
    const store = toStoreFiles(folder);

    await writeFile(store.rootKeyPath, STORY_ROOT_KEY, { mode: 0o600 });
    await runOldInstall(store);

    // A write-ahead log left beside the data file holds commits the copied file would miss.
    invariant(!existsSync(`${store.dataPath}-wal`), 'the install left a write-ahead log');

    return await readFile(store.dataPath);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function runOldInstall(files: InstalledStore): Promise<void> {
  const opened = await openNewInlineStore(files, { log: throwHookFailure });

  const io = { clock: manualClock(STORY_START_MS), ids: systemIDs };
  const held: { nixie: Nixie | null } = { nixie: null };

  const created = await resolveStagedCreation(
    createInstallation(opened.store, {
      ...io,
      keyRing: opened.keyRing,
      roles: NIXIE_ROLES,
      build: (actors) => {
        const nixie = buildNixieBeforeAgents(actors, {
          ...io,
          homeZone: 'UTC',
          log: throwHookFailure,
          mountedSecrets: new Set(opened.rootKeyTexts),
        });

        held.nixie = nixie;

        return { plan: nixie.plan, initialize: nixie.initialize };
      },
    }),
    () => held.nixie?.built.search ?? null,
  );

  invariant(created.kind === 'created', () => `not installed: ${JSON.stringify(created)}`);
}
