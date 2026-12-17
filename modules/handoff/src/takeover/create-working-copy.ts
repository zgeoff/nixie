import { copyFile, mkdtemp, realpath, rm } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { readQueryRows } from '@heynixie/db/database';
import { readOpenErasures } from '@heynixie/log/erasure';
import type { Definitions, RecordInput } from '@heynixie/log/records';
import {
  logProjections,
  withWriteTransaction,
  writeRecordsInTransaction,
} from '@heynixie/log/records';
import {
  checkDatabaseCopies,
  getDataFilePath,
  localDataStorage,
  startWriter,
} from '@heynixie/log/storage';
import type { HoldSource } from '@heynixie/tasks/task';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { readDamagedRecord } from '../check/read-damaged-record';
import { readDataRefusal } from '../check/read-data-refusal';
import { readDeploymentKey } from '../check/read-deployment-key';
import { withDataFiles } from '../check/with-data-files';
import { dataFileNames } from '../constants';
import { buildTakenStepKey } from '../record/build-taken-step-key';
import { handoffCommittedCodec } from '../record/handoff-committed-codec';
import { reminderTakenCodec } from '../record/reminder-taken-codec';
import type {
  PassedOver,
  Refused,
  SourceFingerprint,
  TakenOccurrence,
  TakeoverRefusalCode,
} from '../types';
import { claimLockOrNull } from '../utils/claim-lock-or-null';
import { withIOFailure } from '../utils/with-io-failure';
import { readFileDigest } from './read-file-digest';
import { readSourceDigests } from './read-source-digests';
import { readSourceRefusal } from './read-source-refusal';
import { readTakeoverPlan } from './read-takeover-plan';
import { readTargetRefusal } from './read-target-refusal';
import { writeSyncedRename } from './write-synced-rename';

export interface TakeoverOptions {
  // the stopped v1 data folder, which the takeover reads and never writes
  readonly sourceDir: string;

  // the new working copy, which must not exist yet
  readonly dataDir: string;

  readonly keyFile: string;

  // the fingerprint the operator took from the final stopped v1 folder, independently of this call
  readonly expectedSource: SourceFingerprint;

  // the holds that v1's enabled features add to its gate, as v1's server registers them, such as
  // the spending stop's; an empty list when no such feature is on
  readonly holdSources: readonly HoldSource[];
}

export type Takeover =
  | {
      readonly kind: 'handed-off';
      readonly taken: readonly string[];
      readonly passedOver: readonly PassedOver[];
    }
  | Refused<TakeoverRefusalCode>;

const digestSchema = z.string().regex(/^[0-9a-f]{64}$/u);
const fingerprintSchema = z.object({ 'nixie.db': digestSchema, 'keys.db': digestSchema });

// Copies a stopped v1 data folder into a new working copy, once. It holds v1's own writer lock from
// before the first read of the source until the copy is in place, checks the copy before it writes
// to it, and records what it took in one transaction before one rename makes the copy visible.
export function createWorkingCopy(options: TakeoverOptions): Promise<Takeover> {
  const expected = fingerprintSchema.safeParse(options.expectedSource);

  if (!expected.success) {
    return Promise.resolve({
      kind: 'refused',
      code: 'expected-source-invalid',
      reason: 'give expectedSource the lowercase SHA-256 hex of nixie.db and keys.db',
    });
  }

  return withIOFailure(async (): Promise<Takeover> => {
    const deploymentKey = await readDeploymentKey(options.keyFile);

    if (deploymentKey.kind === 'refused') {
      return deploymentKey;
    }

    const isInSource = await probeTargetInSource(options.sourceDir, options.dataDir);

    if (isInSource) {
      return {
        kind: 'refused',
        code: 'target-in-source',
        reason: `${options.dataDir} is the v1 folder or lies inside it; choose a path outside ${options.sourceDir}`,
      };
    }

    const early = await readTargetRefusal(options.dataDir);

    if (early !== null) {
      return early;
    }

    const lock = claimLockOrNull(options.sourceDir);

    if (lock === null) {
      return {
        kind: 'refused',
        code: 'source-running',
        reason: `another process holds v1's writer lock on ${options.sourceDir}; stop v1 first`,
      };
    }

    try {
      return await createLockedCopy(options, expected.data, deploymentKey.key);
    } finally {
      lock.release();
    }
  });
}

// Compares real paths, so a link or a relative path to the v1 folder is caught before anything opens.
// A target that does not exist yet stands as its parent's real path and its own name.
async function probeTargetInSource(sourceDir: string, dataDir: string): Promise<boolean> {
  const source = await readRealPath(sourceDir);
  const parent = await readRealPath(dirname(resolve(dataDir)));
  const target = await readRealPath(join(parent, basename(dataDir)));

  const path = relative(source, target);

  return path === '' || (path.split(sep)[0] !== '..' && !isAbsolute(path));
}

async function readRealPath(path: string): Promise<string> {
  try {
    return await realpath(path);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return resolve(path);
    }

    throw error;
  }
}

async function createLockedCopy(
  options: TakeoverOptions,
  expected: SourceFingerprint,
  deploymentKey: CryptoKey,
): Promise<Takeover> {
  const target = await readTargetRefusal(options.dataDir);

  if (target !== null) {
    return target;
  }

  const source = await readSourceRefusal(options.sourceDir);

  if (source !== null) {
    return source;
  }

  const digests = await readSourceDigests(options.sourceDir);

  if (!isSameFingerprint(digests, expected)) {
    return {
      kind: 'refused',
      code: 'source-stale',
      reason: `${options.sourceDir} is not the stopped v1 folder the expected fingerprint names`,
    };
  }

  // A fresh folder that only this call owns, beside the target so the rename stays on one file
  // system. mkdtemp makes it with mode 0700. Nothing else at a similar path is opened or removed.
  const stagingDir = await mkdtemp(`${options.dataDir}.handoff-`);

  try {
    await writeStagedFiles(options.sourceDir, stagingDir, digests);

    const staged = await writeStagedTakeover({
      stagingDir,
      target: basename(options.dataDir),
      deploymentKey,
      digests,
      holdSources: options.holdSources,
    });

    if (staged.kind === 'refused') {
      await rm(stagingDir, { recursive: true, force: true });

      return staged;
    }

    await writeSyncedRename(stagingDir, dataFileNames, options.dataDir);

    return staged;
  } catch (error) {
    await rm(stagingDir, { recursive: true, force: true });

    throw error;
  }
}

function isSameFingerprint(left: SourceFingerprint, right: SourceFingerprint): boolean {
  return left['nixie.db'] === right['nixie.db'] && left['keys.db'] === right['keys.db'];
}

// Copies both databases while v1's lock holds, and checks each copy against the source digest.
async function writeStagedFiles(
  sourceDir: string,
  stagingDir: string,
  digests: SourceFingerprint,
): Promise<void> {
  for (const name of dataFileNames) {
    const to = getDataFilePath(stagingDir, name);

    await copyFile(getDataFilePath(sourceDir, name), to);

    const copied = await readFileDigest(to);

    if (copied !== digests[name]) {
      throw new Error(`the copy of ${name} differs from the source`);
    }
  }
}

interface StagedTakeover {
  readonly stagingDir: string;
  readonly target: string;
  readonly deploymentKey: CryptoKey;
  readonly digests: SourceFingerprint;
  readonly holdSources: readonly HoldSource[];
}

async function writeStagedTakeover(staged: StagedTakeover): Promise<Takeover> {
  const refusal = await readDataRefusal(staged.stagingDir, staged.deploymentKey);

  if (refusal !== null) {
    return refusal;
  }

  const copies = await checkDatabaseCopies({
    storage: localDataStorage,
    directory: staged.stagingDir,
    deploymentKey: staged.deploymentKey,

    // v1's sample fails when none of its records still has a key, which a copy whose records were
    // forgotten passes legitimately; every record is decrypted below in its place.
    sampleSize: 0,
  });

  if (copies.status === 'failed') {
    return {
      kind: 'refused',
      code: 'copy-damaged',
      reason: `the stopped v1 databases fail v1's own copy check: ${copies.problems.join('; ')}`,
    };
  }

  const read = await withDataFiles(staged.stagingDir, async (reader) => ({
    damaged: await readDamagedRecord({ writer: reader, deploymentKey: staged.deploymentKey }),
    openErasures: await readOpenErasures({ writer: reader }),
    plan: await readTakeoverPlan(reader.db, staged.holdSources),
    head: await readHead(reader.db),
  }));

  if (read.damaged !== null) {
    return {
      kind: 'refused',
      code: 'copy-damaged',
      reason: `the text of v1 record ${String(read.damaged)} does not decrypt with its own key`,
    };
  }

  if (read.openErasures.length > 0) {
    return {
      kind: 'refused',
      code: 'erasure-open',
      reason: `v1 has ${String(read.openErasures.length)} erasures it has not finished; start v1 so it finishes them, stop it cleanly, then hand off`,
    };
  }

  if (read.plan.kind === 'refused') {
    return read.plan;
  }

  const plan = read.plan;
  const definitions = { snapshotHash: read.head.snapshotHash };

  const inputs: RecordInput[] = [
    ...plan.taken.map((occurrence) => buildTakenInput(occurrence, definitions)),
    {
      kind: handoffCommittedCodec.kind,
      definitions,
      payload: handoffCommittedCodec.encode({
        target: staged.target,
        sourceDigests: staged.digests,
        sourceHead: read.head.sequence,
        taken: plan.taken.map((occurrence) => occurrence.key),
        passedOver: plan.passedOver,
      }),
    },
  ];

  const writer = await startWriter({ dataDir: staged.stagingDir });

  try {
    const log = { writer, deploymentKey: staged.deploymentKey, projections: logProjections };

    await withWriteTransaction(writer, (tx) => writeRecordsInTransaction(tx, log, inputs));
  } finally {
    await writer.stop();
  }

  return {
    kind: 'handed-off',
    taken: plan.taken.map((occurrence) => occurrence.key),
    passedOver: plan.passedOver,
  };
}

interface Head {
  readonly sequence: number;
  readonly snapshotHash: string;
}

// The newest v1 record. v2 applies no v1 definitions, and its records carry this hash because the
// log needs one that a v1 record already holds.
async function readHead(db: Kysely<unknown>): Promise<Head> {
  const [row] = await readQueryRows(
    sql`select sequence, snapshot_hash from records order by sequence desc limit 1`,
    db,
    z.object({ sequence: z.number(), snapshot_hash: z.string() }),
  );

  invariant(row !== undefined, 'a data folder that passed the key check holds a record');

  return { sequence: row.sequence, snapshotHash: row.snapshot_hash };
}

function buildTakenInput(occurrence: TakenOccurrence, definitions: Definitions): RecordInput {
  return {
    kind: reminderTakenCodec.kind,
    definitions,
    stepKey: buildTakenStepKey(occurrence.key),
    payload: reminderTakenCodec.encode(occurrence),
  };
}
