import { chmod, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { InstalledStore } from './write-installed-store.ts';
import type { V1JourneySource } from './write-v1-journey-source.ts';

export type ImportedJourneyStore =
  | { readonly kind: 'imported'; readonly store: InstalledStore; readonly report: unknown }
  | {
      readonly kind: 'refused';
      readonly exitCode: number;

      // Where the refused import was told to write, which a start must refuse.
      readonly store: InstalledStore;
      readonly report: unknown;
    };

const CLI_PATH = join(import.meta.dir, '../../../../migration/v1-cli/src/main.ts');

// Imports the v1 source into a new store in folder by running the import CLI as its own process,
// with only PATH, the test's folders and the definitions folder v1 ran in its environment. A refused
// import is returned, never replaced by a fresh install.
export async function writeImportedJourneyStore(
  folder: string,
  source: V1JourneySource,
): Promise<ImportedJourneyStore> {
  const dataPath = join(folder, 'nixie.db');
  const rootKeyPath = join(folder, 'root.key');

  await writeFile(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));
  await chmod(rootKeyPath, 0o600);

  const child = Bun.spawn(
    [
      'bun',
      CLI_PATH,
      '--source',
      source.sourceDir,
      '--key-file',
      source.keyPath,
      '--fingerprint',
      source.fingerprintPath,
      '--target',
      dataPath,
      '--target-key-file',
      rootKeyPath,
    ],
    {
      cwd: folder,
      env: {
        PATH: Bun.env['PATH'] ?? '',
        HOME: folder,
        TMPDIR: folder,
        NIXIE_FILES_DIR: join(folder, 'files'),
        ...(source.definitionsDir === null ? {} : { NIXIE_DEFINITIONS_DIR: source.definitionsDir }),
      },
      stdout: 'pipe',
      stderr: 'pipe',
    },
  );

  const [exitCode, printed] = await Promise.all([child.exited, new Response(child.stdout).text()]);

  const report: unknown = JSON.parse(printed);

  return exitCode === 0
    ? { kind: 'imported', store: { dataPath, rootKeyPath }, report }
    : { kind: 'refused', exitCode, store: { dataPath, rootKeyPath }, report };
}
