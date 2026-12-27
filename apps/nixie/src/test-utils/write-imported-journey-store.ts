import { chmod, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { toSettledResult } from '@zgeoff/std';
import { z } from 'zod';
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

const importedReport = z.object({
  kind: z.literal('imported'),
  installationID: z.string(),
  manifest: z.object({}),
});

const refusedReport = z.object({
  kind: z.literal('refused'),
  code: z.string(),
  detail: z.string(),
  refusals: z.array(z.unknown()),
});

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
      stderr: 'ignore',
    },
  );

  let printed: string;

  try {
    printed = await new Response(child.stdout).text();
  } catch (error) {
    child.kill('SIGKILL');

    await toSettledResult(child.exited);

    throw error;
  }

  const exitCode = await child.exited;

  let report: unknown;

  try {
    report = JSON.parse(printed);
  } catch {
    // A parser error can quote private output. Report only the process status and length.
    report = null;
  }

  const imported = exitCode === 0 && importedReport.safeParse(report).success;
  const refused = exitCode === 2 && refusedReport.safeParse(report).success;

  if (!imported && !refused) {
    throw new SyntaxError(
      `Invalid import report (exit ${exitCode}, signal ${child.signalCode ?? 'none'}, stdout ${printed.length} characters)`,
    );
  }

  return exitCode === 0
    ? { kind: 'imported', store: { dataPath, rootKeyPath }, report }
    : { kind: 'refused', exitCode, store: { dataPath, rootKeyPath }, report };
}
