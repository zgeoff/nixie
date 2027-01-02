import { openEventLog } from '@heynixie/events';
import type { CopyMark } from '@heynixie/storage';
import type { ActionsEnv } from '../act/types.ts';
import { createActorDirectory } from '../actors/create-actor-directory.ts';
import type { ActorDirectory } from '../actors/create-actor-directory.ts';
import { findActorIssue } from '../actors/find-actor-issue.ts';
import type { EventLog, MarkedProjection, StoppedProjection, Store } from '../core-tier/types.ts';
import { KEY_REFUSAL } from '../installation/constants.ts';
import { resolveInstallation } from '../installation/resolve-installation.ts';
import type {
  InstallationRequest,
  ResolvedInstallation,
} from '../installation/resolve-installation.ts';
import type { Feature, ImportedActor, KernelPlan, StartResult } from '../types.ts';
import { buildEventMigrationRefusal } from './build-event-migration-refusal.ts';
import { buildMigrateRefusal } from './build-migrate-refusal.ts';
import { describeSync } from './describe-sync.ts';
import { listEventMigrations } from './list-event-migrations.ts';
import { listOwnedProjections } from './list-owned-projections.ts';
import { buildFeatureOwners, listOwnerSchemas } from './list-owner-schemas.ts';
import { readLogVersionRefusal } from './read-log-version-refusal.ts';

type Refusal = Extract<StartResult<never>, { kind: 'refused' }>;

export interface LoggedStore {
  readonly kind: 'opened';
  readonly log: EventLog;
  readonly owners: ActionsEnv['owners'];
  readonly installation: ResolvedInstallation;
  readonly directory: ActorDirectory;
  readonly imports: readonly ImportedActor[];

  // Set when the store is an old copy that nothing has started on yet.
  readonly copy: CopyMark | null;
}

export interface OpenPoints {
  // Runs in a commit hook for each index in memory that stops, so it only changes memory.
  readonly onProjectionStopped?: (stopped: StoppedProjection) => void;

  // Runs in a commit hook for each projection that skipped an event, so it only changes memory.
  readonly onProjectionMarked?: (marked: MarkedProjection) => void;
}

// Refuses a store that a newer release wrote, then migrates the tables. One transaction then checks
// and writes the installation, binds the key on a new store, migrates the events and rebuilds the
// projections.
export async function openLoggedStore(
  plan: Pick<
    KernelPlan<readonly Feature[]>,
    'store' | 'keyRing' | 'clock' | 'ids' | 'features' | 'findGrant' | 'importActors'
  >,
  request: InstallationRequest,
  points: OpenPoints,
): Promise<LoggedStore | Refusal> {
  const directory = createActorDirectory(plan.findGrant);
  const owners = buildFeatureOwners(plan.features);
  const schemas = listOwnerSchemas(plan.features);

  const log = openEventLog({
    keyRing: plan.keyRing,
    ids: { uuid: () => plan.ids.uuid() },
    projections: listOwnedProjections(plan.features, owners),
    inMemory: [directory.projection, ...plan.features.flatMap((feature) => feature.inMemory)],
    migrations: listEventMigrations(plan.features),
    ...(points.onProjectionStopped === undefined
      ? {}
      : { onProjectionStopped: points.onProjectionStopped }),
    ...(points.onProjectionMarked === undefined
      ? {}
      : { onProjectionMarked: points.onProjectionMarked }),
  });

  const ledger = await plan.store.readMigrations(schemas);

  if (ledger.refusal !== null) {
    return buildMigrateRefusal(ledger.refusal);
  }

  // A new store has no record of its projections yet.
  const versionRefusal = await plan.store.withReadTransaction((tx) =>
    readLogVersionRefusal(tx, log, ledger.ran > 0),
  );

  if (versionRefusal !== null) {
    return versionRefusal;
  }

  const migrated = await plan.store.runMigrations(schemas, plan.clock.now());

  if (migrated.kind === 'refused') {
    return buildMigrateRefusal(migrated);
  }

  const copy = request.step === 'start' ? await plan.store.readCopyMark() : null;

  const ready = await readyLog(plan.store, log, request);

  if (ready.kind === 'refused') {
    return ready;
  }

  const imports = plan.importActors?.() ?? [];
  const issue = findActorIssue(ready, directory, imports);

  if (issue !== null) {
    return { kind: 'refused', reason: 'actors', detail: issue };
  }

  directory.install(ready.actors.values());

  return { kind: 'opened', log, owners, installation: ready, copy, directory, imports };
}

// Refuses a key the log was not made with, then checks the installation before anything else
// writes (it binds the key only on an empty store it installs), migrates the events, rebuilds stale
// projections and replays the in-memory ones, all in one transaction.
async function readyLog(
  store: Store,
  log: EventLog,
  request: InstallationRequest,
): Promise<ResolvedInstallation | Refusal> {
  try {
    return await store.withWriteTransaction(async (tx) => {
      const check = await log.checkKeyRing(tx);

      if (check.kind === 'mismatched') {
        throw new StartRefusedError(KEY_REFUSAL.reason, KEY_REFUSAL.detail);
      }

      const installation = await resolveInstallation(tx, log, request, check.kind === 'matched');

      if (installation.kind === 'refused') {
        throw new StartRefusedError(installation.reason, installation.detail);
      }

      const migrated = await log.runEventMigrations(tx);

      if (migrated.kind === 'refused') {
        const refusal = buildEventMigrationRefusal(migrated);

        throw new StartRefusedError(refusal.reason, refusal.detail);
      }

      const synced = await log.syncProjections(tx);

      if (synced.kind !== 'synced') {
        // On an empty installation a migration only records its name. No event could have
        // supplied private text to the failure, so keep the underlying setup diagnostic.
        const applied = (await log.readHeadSeq(tx)) === 0 ? [] : migrated.applied;

        throw new StartRefusedError('projection', describeSync(synced, applied));
      }

      await log.replayInMemory(tx);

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
