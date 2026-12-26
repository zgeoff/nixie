import { readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import type { FeatureImporter } from '../extension/types.ts';
import { claimSourceLock } from '../source/claim-source-lock.ts';
import { createSealedOpener, readDeploymentKey } from '../source/create-sealed-opener.ts';
import { openV1Database } from '../source/open-v1-database.ts';
import { parseFingerprint } from '../source/parse-fingerprint.ts';
import { pickPreflightRefusal } from '../source/pick-preflight-refusal.ts';
import { pickFingerprintRefusal } from './pick-fingerprint-refusal.ts';
import { readCheckedSource } from './read-checked-source.ts';
import { readDamageRefusal } from './read-damage-refusal.ts';
import { probeDirectory, readPreflightFacts } from './read-preflight-facts.ts';
import { readSchemaRefusal } from './read-schema-refusal.ts';
import { refuse } from './refuse.ts';
import type { ImportOptions, ImportOutcome, ImportRun, ImportTarget } from './types.ts';
import { writeTarget } from './write-target.ts';

// Imports one stopped v1 source into a new v2 data file, or refuses with every reason found. The
// source is never written, and nothing appears at the target unless the import verified and
// activated. Each feature importer carries its own v1 tables; the history is imported first.
export async function runImport(
  options: ImportOptions,
  importers: readonly FeatureImporter[],
  target: ImportTarget,
): Promise<ImportOutcome> {
  const sourceIsDirectory = probeDirectory(options.sourceDir);

  // Every later step reads the real folders, so a link to a folder cannot split the lock from the
  // files it guards, and the write goes where the checks looked.
  const real = {
    ...options,
    sourceDir: sourceIsDirectory ? realpathSync(options.sourceDir) : options.sourceDir,
    targetPath: readRealTargetPath(options.targetPath),
    filesDir: probeDirectory(options.filesDir)
      ? realpathSync(options.filesDir)
      : readRealTargetPath(options.filesDir),
  };

  // v1 holds its lock for as long as it runs, so a held lock explains every later symptom, such as
  // a write-ahead log, and is reported first. Every file check runs under the lock.
  const lock = sourceIsDirectory ? claimSourceLock(real.sourceDir) : null;

  if (sourceIsDirectory && lock === null) {
    return refuse([
      {
        code: 'source-running',
        detail: 'a v1 process holds the source; stop v1 and run the import again',
      },
    ]);
  }

  try {
    return await runUnderLock(real, importers, target);
  } finally {
    lock?.release();
  }
}

function readRealTargetPath(targetPath: string): string {
  const target = resolve(targetPath);

  return probeDirectory(dirname(target))
    ? join(realpathSync(dirname(target)), basename(target))
    : target;
}

async function runUnderLock(
  options: ImportOptions,
  importers: readonly FeatureImporter[],
  target: ImportTarget,
): Promise<ImportOutcome> {
  const preflight = pickPreflightRefusal(readPreflightFacts(options));

  if (preflight !== null) {
    return refuse([preflight]);
  }

  const parsed = parseFingerprint(readFileSync(options.fingerprintFile, 'utf8'));

  if (parsed.kind === 'invalid') {
    return refuse([parsed.refusal]);
  }

  const deploymentKey = await readDeploymentKey(readFileSync(options.keyFile, 'utf8'));

  if (deploymentKey === null) {
    return refuse([{ code: 'key-wrong', detail: 'the --key-file must hold base64 of 32 bytes' }]);
  }

  const run = {
    options,
    importers,
    target,
    fingerprint: parsed.fingerprint,
    opener: createSealedOpener(deploymentKey),
  };

  return runOnCopy(run);
}

async function runOnCopy(run: ImportRun): Promise<ImportOutcome> {
  const copies = {
    nixie: readFileSync(join(run.options.sourceDir, 'nixie.db')),
    keys: readFileSync(join(run.options.sourceDir, 'keys.db')),
  };

  const mismatch = pickFingerprintRefusal(
    { nixieDB: hashBytes(copies.nixie), keysDB: hashBytes(copies.keys) },
    run.fingerprint,
  );

  if (mismatch !== null) {
    return refuse([mismatch]);
  }

  const empty = (['nixie', 'keys'] as const).filter((name) => copies[name].length === 0);

  if (empty.length > 0) {
    return refuse([
      {
        code: 'source-damaged',
        detail: `${empty.map((name) => `${name}.db`).join(' and ')} is empty; restore it from a backup`,
      },
    ]);
  }

  const databases = {
    nixie: openV1Database(copies.nixie),
    keys: openV1Database(copies.keys),
  };

  try {
    const early = readSchemaRefusal(databases.nixie) ?? readDamageRefusal(databases);

    if (early !== null) {
      return refuse([early]);
    }

    const checked = await readCheckedSource(run, databases);

    if (checked.kind === 'refused') {
      return checked;
    }

    return await writeTarget(run, checked);
  } finally {
    databases.nixie.close();
    databases.keys.close();
  }
}

function hashBytes(bytes: Uint8Array): string {
  return new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
}
