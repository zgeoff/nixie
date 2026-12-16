import { copyFile, mkdir, rm } from 'node:fs/promises';
import { readQueryRows } from '@heynixie/db/database';
import type { Definitions, RecordInput } from '@heynixie/log/records';
import {
  logProjections,
  withWriteTransaction,
  writeRecordsInTransaction,
} from '@heynixie/log/records';
import { getDataFilePath, startWriter } from '@heynixie/log/storage';
import type { Kysely } from 'kysely';
import { sql } from 'kysely';
import invariant from 'tiny-invariant';
import { z } from 'zod';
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
export async function createWorkingCopy(options: TakeoverOptions): Promise<Takeover> {
  const expected = fingerprintSchema.safeParse(options.expectedSource);

  if (!expected.success) {
    return {
      kind: 'refused',
      code: 'expected-source-invalid',
      reason: 'give expectedSource the lowercase SHA-256 hex of nixie.db and keys.db',
    };
  }

  const deploymentKey = await readDeploymentKey(options.keyFile);

  if (deploymentKey.kind === 'refused') {
    return deploymentKey;
  }

  return withIOFailure(async (): Promise<Takeover> => {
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

  const stagingDir = `${options.dataDir}.handoff`;

  await rm(stagingDir, { recursive: true, force: true });
  await mkdir(stagingDir);

  try {
    await writeStagedFiles(options.sourceDir, stagingDir, digests);

    const staged = await writeStagedTakeover({ stagingDir, deploymentKey, digests });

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
  readonly deploymentKey: CryptoKey;
  readonly digests: SourceFingerprint;
}

async function writeStagedTakeover(staged: StagedTakeover): Promise<Takeover> {
  const refusal = await readDataRefusal(staged.stagingDir, staged.deploymentKey);

  if (refusal !== null) {
    return refusal;
  }

  const read = await withDataFiles(staged.stagingDir, async (reader) => ({
    plan: await readTakeoverPlan(reader.db),
    head: await readHead(reader.db),
  }));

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
