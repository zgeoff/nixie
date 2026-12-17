import { chmod, copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

export interface V1JourneySource {
  // v1's stopped data folder: its data store and its key store.
  readonly sourceDir: string;

  // The v1 deployment key that unlocks the key store, readable only by its owner.
  readonly keyPath: string;

  // The operator's sha256 fingerprint of the stopped stores, as the import checks it.
  readonly fingerprintPath: string;

  // The definitions folder v1 last seeded and ran, which the import checks against v1's record of
  // it; null when v1 never seeded one.
  readonly definitionsDir: string | null;
}

// journey: a conversation, memory, notes, reminders and a job. empty: a v1 install that ran once
// and holds no record of any feature.
export type V1JourneyVariant = 'journey' | 'empty';

// Writes a stopped v1 source that the imported journeys start from into folder. v1's own code wrote
// every row, with invented content, so the source holds nothing of a real installation.
export async function writeV1JourneySource(
  folder: string,
  variant: V1JourneyVariant,
): Promise<V1JourneySource> {
  const fixtureDir = join(import.meta.dir, 'fixtures', `v1-${variant}`);
  const sourceDir = join(folder, `v1-${variant}-source`);
  const keyPath = join(folder, `v1-${variant}-deployment.key`);
  const fingerprintPath = join(folder, `v1-${variant}-source.sha256`);

  await mkdir(sourceDir, { recursive: true });
  await writeGunzipped(join(fixtureDir, 'nixie.db.gz'), join(sourceDir, 'nixie.db'));
  await writeGunzipped(join(fixtureDir, 'keys.db.gz'), join(sourceDir, 'keys.db'));
  await copyFile(join(fixtureDir, 'source.sha256'), fingerprintPath);
  await copyFile(join(fixtureDir, 'deployment.key'), keyPath);
  await chmod(keyPath, 0o400);

  const definitionsDir = join(fixtureDir, 'definitions');

  const hasDefinitions = await Bun.file(join(definitionsDir, 'nixie.yaml')).exists();

  return {
    sourceDir,
    keyPath,
    fingerprintPath,
    definitionsDir: hasDefinitions ? definitionsDir : null,
  };
}

async function writeGunzipped(packedPath: string, path: string): Promise<void> {
  const packed = await Bun.file(packedPath).bytes();

  await Bun.write(path, Bun.gunzipSync(packed));
}
