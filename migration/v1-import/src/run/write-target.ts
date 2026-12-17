import { closeSync, existsSync, openSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { Store } from '@heynixie/core';
import { stageImport } from '@heynixie/core/import';
import { openSqliteStore } from '@heynixie/store-sqlite';
import { systemClock } from '@zgeoff/std';
import { describeTargetRecovery } from '../source/describe-target-recovery.ts';
import { readFingerprintRefusal } from './read-fingerprint-refusal.ts';
import { describeError, refuse } from './refuse.ts';
import { removeQuietly } from './remove-quietly.ts';
import type { CheckedSource, ImportOutcome, ImportRun } from './types.ts';
import { writeImport } from './write-import.ts';

// The files SQLite and the v2 store create beside a database.
const companionSuffixes = ['-wal', '-shm', '-journal', '-lock'];

// Creates the target file exclusively and imports into it while core keeps it unactivated, so no
// v2 process will start it. Activation is the last commit. A run that ends before activation
// removes the file it created; a crash leaves an unactivated file that refuses to start.
export async function writeTarget(run: ImportRun, checked: CheckedSource): Promise<ImportOutcome> {
  const target = resolve(run.options.targetPath);
  const keyRing = run.target.openKeyRing(run.options.targetKeyFile);

  if (keyRing.kind === 'refused') {
    return refuse([{ code: 'key-missing', detail: keyRing.detail }]);
  }

  const created = createTargetFile(target);

  if (created !== null) {
    return created;
  }

  let isActivated = false;

  // Files beside the target that exist before the store opens belong to someone else, even when
  // they appeared after the checks, so cleanup never touches them.
  const ownedPaths = [target, ...companionSuffixes.map((suffix) => `${target}${suffix}`)].filter(
    (path) => path === target || !existsSync(path),
  );

  try {
    const opened = openSqliteStore(target);

    if (opened.kind !== 'opened') {
      return refuse([
        { code: 'staging-failed', detail: `could not open the new store (${opened.kind})` },
      ]);
    }

    const store = opened.store;

    try {
      const staged = stageImport({
        store,
        keyRing: keyRing.keyRing,
        features: run.target.features,
        clock: systemClock,
      });

      if (staged.kind === 'refused') {
        return refuse([{ code: 'staging-failed', detail: staged.reason }]);
      }

      const written = await writeImport(staged, run.importers, checked);

      if (written.kind === 'refused') {
        return written;
      }

      const changed = await readFingerprintRefusal(run.options.sourceDir, run.fingerprint);

      if (changed !== null) {
        return refuse([
          { ...changed, detail: `the source changed during the import: ${changed.detail}` },
        ]);
      }

      const activated = staged.activate({
        sourceFingerprint: `nixie.db:${run.fingerprint.nixieDB},keys.db:${run.fingerprint.keysDB}`,
        counts: written.counts,
      });

      isActivated = true;

      return { ...written, installationID: activated.installationID };
    } finally {
      closeQuietly(store);
    }
  } finally {
    if (!isActivated) {
      for (const path of ownedPaths) {
        removeQuietly(path);
      }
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

// The activate commit is durable before close, so a close error must not turn an import into a
// refusal, and before activation it must not hide the refusal being returned.
function closeQuietly(store: Store): void {
  try {
    store.close();
  } catch (error) {
    process.stderr.write(`closing the new store failed: ${describeError(error)}\n`);
  }
}
