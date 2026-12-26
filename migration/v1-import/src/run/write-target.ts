import { closeSync, existsSync, mkdirSync, openSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { JsonObject } from '@heynixie/events';
import type { Store } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { isJsonObject } from '../history/build-history-imports.ts';
import { claimSourceLock } from '../source/claim-source-lock.ts';
import { describeTargetRecovery } from '../source/describe-target-recovery.ts';
import { buildFeatureFingerprint } from './build-feature-fingerprint.ts';
import { createTrackedFiles } from './create-tracked-files.ts';
import { readFingerprintRefusal } from './read-fingerprint-refusal.ts';
import { describeError, refuse } from './refuse.ts';
import { removeQuietly } from './remove-quietly.ts';
import type {
  CheckedSource,
  ImportManifest,
  ImportOutcome,
  ImportRun,
  ImportTarget,
  ImportedActor,
  Refused,
  WrittenHistory,
} from './types.ts';
import { writeDefinitions } from './write-definitions.ts';
import { writeHistory } from './write-history.ts';

// The files SQLite and the v2 store create beside a database.
const companionSuffixes = ['-wal', '-shm', '-journal', '-lock'];

// Creates the installation in a new target file, which no v2 process starts until activation, the
// last commit. An import that ends before it removes the data file and each file it wrote in the
// files folder; a crash leaves them, and nixie refuses to start on the unactivated data file.
export async function writeTarget(run: ImportRun, checked: CheckedSource): Promise<ImportOutcome> {
  const target = resolve(run.options.targetPath);
  const keyRing = run.target.openKeyRing(run.options.targetKeyFile);

  if (keyRing.kind === 'refused') {
    return refuse([{ code: 'key-missing', detail: keyRing.detail }]);
  }

  const filesDir = run.options.filesDir;
  const openedFiles = run.target.openFiles(run.options);

  if (openedFiles.kind === 'refused') {
    return refuse([{ code: 'files-folder', detail: openedFiles.detail }]);
  }

  const created = createTargetFile(target);

  if (created !== null) {
    return created;
  }

  let isActivated = false;
  let lock: ReturnType<typeof claimSourceLock> = null;
  const isNew = !existsSync(filesDir);
  const files = createTrackedFiles(openedFiles.storage, { path: filesDir, isNew });

  // Files beside the target that exist before the store opens belong to someone else, even when
  // they appeared after the checks, so cleanup never touches them.
  const ownedPaths = [target, ...companionSuffixes.map((suffix) => `${target}${suffix}`)].filter(
    (path) => path === target || !existsSync(path),
  );

  try {
    // Different targets can pass preflight with the same empty folder. Hold its directory
    // lock through activation or cleanup, and check it again while we hold the lock.
    try {
      if (isNew) {
        mkdirSync(filesDir, { mode: 0o700 });
      }

      lock = claimSourceLock(filesDir);

      if (
        lock === null ||
        !lock.probeCurrent() ||
        realpathSync(filesDir) !== filesDir ||
        readdirSync(filesDir).length > 0
      ) {
        return refuse([
          {
            code: 'files-folder',
            detail: 'the files folder changed or is in use by another import',
          },
        ]);
      }
    } catch (error) {
      return refuse([{ code: 'files-folder', detail: describeError(error) }]);
    }

    const opened = await run.target.openStore(target);

    if (opened.kind !== 'opened') {
      return refuse([
        { code: 'staging-failed', detail: `could not open the new store: ${opened.detail}` },
      ]);
    }

    try {
      const actors = mintActors();

      const parts = {
        actors,
        files: files.storage,
        fingerprint: buildFeatureFingerprint(keyRing.keyRing),
      };

      const held: { history: WrittenHistory | null; manifest: ImportManifest | null } = {
        history: null,
        manifest: null,
      };

      const installed = await run.target.create({
        store: { ...opened.store, close: () => closeQuietly(opened.store) },
        keyRing: keyRing.keyRing,
        actors,
        files: files.storage,
        writeHistory: async (staged) => {
          const history = await writeHistory(staged, run.importers, checked, parts);

          if (history.kind === 'refused') {
            throw new ImportRefusedError(history);
          }

          held.history = history;
        },
        writeDefinitions: async (staged) => {
          invariant(held.history !== null, 'the history is written first');

          const written = await writeDefinitions(staged, run.importers, checked, {
            ...parts,
            history: held.history,
          });

          if (written.kind === 'refused') {
            throw new ImportRefusedError(written);
          }

          // The last step before the activation commit, so a source that changed never activates.
          const changed = await readFingerprintRefusal(run.options.sourceDir, run.fingerprint);

          if (changed !== null) {
            throw new ImportRefusedError(
              refuse([
                { ...changed, detail: `the source changed during the import: ${changed.detail}` },
              ]),
            );
          }

          held.manifest = { sourceFingerprint: run.fingerprint, ...written.manifest };

          return {
            sourceFingerprint: `nixie.db:${run.fingerprint.nixieDB},keys.db:${run.fingerprint.keysDB}`,
            manifest: toJsonObject(held.manifest),
          };
        },
      });

      if (installed.kind === 'refused') {
        return refuse([{ code: 'staging-failed', detail: installed.detail }]);
      }

      invariant(held.manifest !== null, 'an activated import wrote its manifest');

      isActivated = true;

      return {
        kind: 'imported',
        installationID: installed.installationID,
        manifest: held.manifest,
      };
    } catch (error) {
      if (error instanceof ImportRefusedError) {
        return error.refused;
      }

      throw error;
    } finally {
      await closeTargetQuietly(run.target);
    }
  } finally {
    try {
      if (!isActivated) {
        for (const path of ownedPaths) {
          removeQuietly(path);
        }
      }

      if (lock?.probeCurrent() === true) {
        if (isActivated) {
          files.removeUnusedFolder();
        } else {
          await files.removeWritten();
        }
      }
    } finally {
      lock?.release();
    }
  }
}

// `wx` fails when anything exists at the path, so two runs can never share a target, and a file
// left by an earlier run is never overwritten.
function createTargetFile(target: string): ImportOutcome | null {
  // The checks ran on the real target folder; a link swapped into its path since then would move
  // the write somewhere unchecked.
  if (realpathSync(dirname(target)) !== dirname(target)) {
    return refuse([
      {
        code: 'staging-failed',
        detail: `the folder of ${target} changed during the import; check it and import again`,
      },
    ]);
  }

  try {
    closeSync(openSync(target, 'wx', 0o600));

    return null;
  } catch (error) {
    const exists = error instanceof Error && 'code' in error && error.code === 'EEXIST';

    return refuse([
      exists
        ? { code: 'target-exists', detail: describeTargetRecovery(target) }
        : { code: 'staging-failed', detail: `could not create ${target}: ${describeError(error)}` },
    ]);
  }
}

// v1 has no actor IDs of its own, so each role gets a random ID here, once, and the installation
// keeps it.
function mintActors(): ImportedActor[] {
  return [
    { role: 'owner', id: crypto.randomUUID(), label: 'Owner' },
    { role: 'assistant', id: crypto.randomUUID(), label: 'Assistant' },
  ];
}

// The creation closes the store after its activation commit, so a failed close must not reject it
// and remove an activated installation.
async function closeQuietly(store: Store): Promise<void> {
  try {
    await store.close();
  } catch (error) {
    process.stderr.write(`closing the new store failed: ${describeError(error)}\n`);
  }
}

function toJsonObject(manifest: ImportManifest): JsonObject {
  const parsed: unknown = structuredClone(manifest);

  invariant(isJsonObject(parsed), 'the manifest is a JSON object');

  return parsed;
}

// The activate commit is durable before close, so a close error must not turn an import into a
// refusal, and before activation it must not hide the refusal being returned.
async function closeTargetQuietly(target: ImportTarget): Promise<void> {
  try {
    for (const line of await target.close()) {
      process.stderr.write(`${line}\n`);
    }
  } catch (error) {
    process.stderr.write(
      `closing what the import opened beside the store failed: ${describeError(error)}\n`,
    );
  }
}

// Stops the creation with the import's own refusal, which the kernel passes back unchanged.
class ImportRefusedError extends Error {
  readonly refused: Refused;

  constructor(refused: Refused) {
    super(refused.detail);

    this.name = 'ImportRefusedError';
    this.refused = refused;
  }
}
