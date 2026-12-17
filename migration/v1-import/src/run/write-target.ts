import { closeSync, existsSync, openSync, realpathSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import type { JsonObject } from '@heynixie/events';
import type { Store } from '@heynixie/storage';
import invariant from 'tiny-invariant';
import { isJsonObject } from '../history/build-history-imports.ts';
import { describeTargetRecovery } from '../source/describe-target-recovery.ts';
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
} from './types.ts';
import { writeImport } from './write-import.ts';

// The files SQLite and the v2 store create beside a database.
const companionSuffixes = ['-wal', '-shm', '-journal', '-lock'];

// Creates the target file exclusively and imports into it while the kernel keeps it staged, so no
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
    const opened = await run.target.openStore(target);

    if (opened.kind !== 'opened') {
      return refuse([
        { code: 'staging-failed', detail: `could not open the new store: ${opened.detail}` },
      ]);
    }

    const store = opened.store;

    try {
      const actors = mintActors();

      const staged = await run.target.stage(store, keyRing.keyRing, actors);

      if (staged.kind === 'refused') {
        return refuse([{ code: 'staging-failed', detail: staged.detail }]);
      }

      const written = await writeImport(staged.staged, run.importers, checked, actors);

      if (written.kind === 'refused') {
        return written;
      }

      const changed = await readFingerprintRefusal(run.options.sourceDir, run.fingerprint);

      if (changed !== null) {
        return refuse([
          { ...changed, detail: `the source changed during the import: ${changed.detail}` },
        ]);
      }

      const manifest: ImportManifest = { sourceFingerprint: run.fingerprint, ...written.manifest };

      const activated = await staged.staged.activate({
        sourceFingerprint: `nixie.db:${run.fingerprint.nixieDB},keys.db:${run.fingerprint.keysDB}`,
        manifest: toJsonObject(manifest),
      });

      if (activated.kind === 'refused') {
        return refuse([
          { code: 'staging-failed', detail: `activation refused: ${activated.detail}` },
        ]);
      }

      isActivated = true;

      return { kind: 'imported', installationID: activated.installationID, manifest };
    } finally {
      await closeTargetQuietly(run.target);
      await closeQuietly(store);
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

// v1 has no actor IDs of its own, so each role gets a random ID here, once, and the installation
// keeps it.
function mintActors(): ImportedActor[] {
  return [
    { role: 'owner', id: crypto.randomUUID(), label: 'Owner' },
    { role: 'assistant', id: crypto.randomUUID(), label: 'Assistant' },
  ];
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

async function closeQuietly(store: Store): Promise<void> {
  try {
    await store.close();
  } catch (error) {
    process.stderr.write(`closing the new store failed: ${describeError(error)}\n`);
  }
}
