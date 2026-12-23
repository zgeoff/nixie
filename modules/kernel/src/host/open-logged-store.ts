import { buildOwnedProjections, openEventLog } from '@heynixie/events';
import type { CopyMark } from '@heynixie/storage';
import type { ActionsEnv } from '../act/types.ts';
import type {
  EventLog,
  MarkedProjection,
  ProjectionVersions,
  StoppedProjection,
  Store,
} from '../core-tier/types.ts';
import { resolveInstallation } from '../installation/resolve-installation.ts';
import type {
  InstallationRequest,
  ResolvedInstallation,
} from '../installation/resolve-installation.ts';
import { KERNEL_OWNER, KERNEL_PROJECTIONS } from '../schema/kernel-owner.ts';
import type { Feature, KernelPlan, StartResult } from '../types.ts';
import { buildMigrateRefusal } from './build-migrate-refusal.ts';
import { describeSync } from './describe-sync.ts';
import { buildFeatureOwners, listOwnerSchemas } from './list-owner-schemas.ts';

type Refusal = Extract<StartResult<never>, { kind: 'refused' }>;

export interface LoggedStore {
  readonly kind: 'opened';
  readonly log: EventLog;
  readonly owners: ActionsEnv['owners'];
  readonly installation: ResolvedInstallation;

  // Set when the store is an old copy that nothing has started on yet.
  readonly copy: CopyMark | null;
}

export interface OpenPoints {
  // Runs in a commit hook for each index in memory that stops, so it only changes memory.
  readonly onProjectionStopped?: (stopped: StoppedProjection) => void;

  // Runs in a commit hook for each projection that skipped an event, so it only changes memory.
  readonly onProjectionMarked?: (marked: MarkedProjection) => void;

  // Runs before an upgrade changes a store, on one with migrations to run, or with a projection that
  // another version built.
  readonly beforeUpgrade?: () => Promise<void>;

  // Test-only: runs after the migrations commit and before the installation's transaction.
  readonly afterMigrations?: () => Promise<void>;
}

// Refuses a store that a newer release wrote, then migrates. One transaction then checks and writes
// the installation, binds the key on a new store, and rebuilds the projections. Staging an import opens the store this way too.
export async function openLoggedStore(
  plan: Pick<KernelPlan<readonly Feature[]>, 'store' | 'keyRing' | 'clock' | 'ids' | 'features'>,
  request: InstallationRequest,
  points: OpenPoints,
): Promise<LoggedStore | Refusal> {
  const owners = buildFeatureOwners(plan.features);
  const schemas = listOwnerSchemas(plan.features);

  const log = openEventLog({
    keyRing: plan.keyRing,
    ids: { uuid: () => plan.ids.uuid() },
    projections: [
      buildOwnedProjections(KERNEL_OWNER, KERNEL_PROJECTIONS, { mustForget: true }),
      ...plan.features.map((feature) =>
        buildOwnedProjections(readOwner(owners, feature.name), feature.projections),
      ),
    ],
    inMemory: plan.features.flatMap((feature) => feature.inMemory),
    ...(points.onProjectionStopped === undefined
      ? {}
      : { onProjectionStopped: points.onProjectionStopped }),
    ...(points.onProjectionMarked === undefined
      ? {}
      : { onProjectionMarked: points.onProjectionMarked }),
  });

  const ledger = await plan.store.readMigrations(schemas);

  // Before a copy is taken, so a store that is only ahead gets none.
  if (ledger.refusal !== null) {
    return buildMigrateRefusal(ledger.refusal);
  }

  // A new store has no record of its projections yet.
  const versions: ProjectionVersions =
    ledger.ran === 0
      ? { kind: 'same' }
      : await plan.store.withReadTransaction((tx) => log.readProjectionVersions(tx));

  if (versions.kind === 'newer') {
    return {
      kind: 'refused',
      reason: 'newer-store',
      detail: `a newer release wrote this store: it holds version ${String(versions.recorded)} of ${versions.owner}.${versions.name}, and this release has version ${String(versions.installed)}`,
    };
  }

  if (ledger.pending > 0 || versions.kind === 'changed') {
    await points.beforeUpgrade?.();
  }

  const migrated = await plan.store.runMigrations(schemas, plan.clock.now());

  if (migrated.kind === 'refused') {
    return buildMigrateRefusal(migrated);
  }

  await points.afterMigrations?.();

  const copy = request.step === 'start' ? await plan.store.readCopyMark() : null;

  const ready = await readyLog(plan.store, log, request, copy);

  if (ready.kind === 'refused') {
    return ready;
  }

  return { kind: 'opened', log, owners, installation: ready, copy };
}

function readOwner<T>(owners: ReadonlyMap<string, T>, name: string): T {
  const owner = owners.get(name);

  if (owner === undefined) {
    throw new Error(`the feature ${name} has no owner`);
  }

  return owner;
}

// Refuses a key the log was not made with, then checks the installation before anything else
// writes (it binds the key only on an empty store it installs), rebuilds stale projections and
// replays the in-memory ones, all in one transaction.
async function readyLog(
  store: Store,
  log: EventLog,
  request: InstallationRequest,
  copy: CopyMark | null,
): Promise<ResolvedInstallation | Refusal> {
  try {
    return await store.withWriteTransaction(async (tx) => {
      const check = await log.checkKeyRing(tx);

      if (check.kind === 'mismatched') {
        throw new StartRefusedError('key', 'the root key is not the one this log was made with');
      }

      const installation = await resolveInstallation(tx, log, request, check.kind === 'matched');

      if (installation.kind === 'refused') {
        throw new StartRefusedError(installation.reason, installation.detail);
      }

      // What was forgotten after the copy was taken has no key left, so it is forgotten here too.
      if (copy !== null) {
        await log.eraseKeyless(tx, { actorID: 'kernel', atMs: request.nowMs });
      }

      const synced = await log.syncProjections(tx);

      if (synced.kind !== 'synced') {
        throw new StartRefusedError('projection', describeSync(synced));
      }

      const replayed = await log.replayInMemory(tx);

      if (replayed.kind === 'failed') {
        throw new StartRefusedError(
          'projection',
          `${replayed.name} can't read event ${replayed.eventID}: ${replayed.detail}`,
        );
      }

      return installation;
    });
  } catch (error) {
    if (error instanceof StartRefusedError) {
      return { kind: 'refused', reason: error.reason, detail: error.message };
    }

    throw error;
  }
}

// Rolls back start's transaction and carries the refusal out of it.
class StartRefusedError extends Error {
  readonly reason: Refusal['reason'];

  constructor(reason: Refusal['reason'], detail: string) {
    super(detail);

    this.name = 'StartRefusedError';
    this.reason = reason;
  }
}
