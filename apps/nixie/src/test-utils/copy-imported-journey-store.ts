import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import invariant from 'tiny-invariant';
import { writeImportedJourneyStore } from './write-imported-journey-store.ts';
import type { InstalledStore } from './write-installed-store.ts';
import { writeV1JourneySource } from './write-v1-journey-source.ts';
import type { V1JourneyVariant } from './write-v1-journey-source.ts';

export interface ImportedJourneyCopy {
  readonly store: InstalledStore;

  // the import CLI's JSON report
  readonly report: unknown;
}

interface ImportedJourney {
  readonly data: Uint8Array;
  readonly rootKey: Uint8Array;
  readonly report: unknown;
}

// An import runs the CLI as its own process and takes over a second. The full source is imported
// while the test file loads, so its cost never lands on whichever test runs first.
const importedOnLoad = await createImport('journey');

const imports = new Map<V1JourneyVariant, Promise<ImportedJourney>>([
  ['journey', Promise.resolve(importedOnLoad)],
]);

// Copies the store that the import CLI makes of a v1 source, and its root key, into a folder of its
// own in folder. Each source is imported once per test process and kept as bytes. Concurrent
// callers share one import.
export async function copyImportedJourneyStore(
  folder: string,
  variant: V1JourneyVariant,
): Promise<ImportedJourneyCopy> {
  const imported = await (imports.get(variant) ?? createSharedImport(variant));

  const target = join(folder, `imported-${variant}`);
  const store = { dataPath: join(target, 'nixie.db'), rootKeyPath: join(target, 'root.key') };

  await mkdir(target);
  await writeFile(store.rootKeyPath, imported.rootKey, { mode: 0o600 });
  await writeFile(store.dataPath, imported.data, { mode: 0o600 });

  return { store, report: structuredClone(imported.report) };
}

async function createImport(variant: V1JourneyVariant): Promise<ImportedJourney> {
  const folder = await mkdtemp(join(tmpdir(), 'nixie-imported-'));

  try {
    const source = await writeV1JourneySource(folder, variant);
    const imported = await writeImportedJourneyStore(folder, source);

    invariant(
      imported.kind === 'imported',
      `the ${variant} v1 source did not import: ${JSON.stringify(imported.report)}`,
    );

    // A write-ahead log left beside the data file holds commits the copied file would miss.
    invariant(!existsSync(`${imported.store.dataPath}-wal`), 'the import left a write-ahead log');

    return {
      data: await readFile(imported.store.dataPath),
      rootKey: await readFile(imported.store.rootKeyPath),
      report: imported.report,
    };
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

function createSharedImport(variant: V1JourneyVariant): Promise<ImportedJourney> {
  const importing = createImport(variant);

  imports.set(variant, importing);

  return importing;
}
