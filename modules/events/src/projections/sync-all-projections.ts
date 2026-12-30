import type { WriteTransaction } from '@heynixie/storage';
import { DamagedRecordError } from '../log/damaged-record-error.ts';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import { stopTransactionMemory } from '../log/find-transaction-memory.ts';
import type { BoundProjection, KeyRing, MarkedProjection, ProjectionSync } from '../types.ts';
import { parseRecordedVersion } from './parse-recorded-version.ts';
import { rebuildProjection } from './rebuild-projection.ts';
import { removeRetiredProjections } from './remove-retired-projections.ts';
import { ReplayError } from './replay-error.ts';
import type { ReplayLog } from './types.ts';

// Rebuilds each projection whose ledger row is missing, names another version or is marked stale,
// each in its own savepoint, and records the version and the kinds it rebuilt. Only a new version
// can fail the sync. A projection that was only marked skips what it can't read, and tells onMarked.
export async function syncAllProjections(
  tx: WriteTransaction,
  keyRing: KeyRing,
  projections: readonly BoundProjection[],
  onMarked: (marked: MarkedProjection) => void,
): Promise<ProjectionSync> {
  const duplicate = findDuplicateProjection(projections);

  if (duplicate !== undefined) {
    return { kind: 'duplicate-projection', owner: duplicate.owner, name: duplicate.name };
  }

  stopTransactionMemory(tx);

  const rebuilt: { owner: string; name: string; throughSeq: number }[] = [];

  if (projections.length === 0) {
    return { kind: 'synced', rebuilt };
  }

  const rows = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_projections')
    .select(['owner', 'name', 'version', 'stale'])
    .execute();

  await removeRetiredProjections(tx, rows, projections);

  const ledger = new Map(rows.map((row) => [JSON.stringify([row.owner, row.name]), row]));

  const whole: ReplayLog = {
    kind: 'whole',
    isEmpty: rows.length === 0 && hasSeveralReaders(projections) ? null : false,
  };

  for (const projection of projections) {
    const key = toLedgerKey(projection);
    const recorded = ledger.get(key);

    const isSameVersion =
      recorded !== undefined && parseRecordedVersion(recorded.version) === projection.version;

    if (!isSameVersion || recorded.stale === 1) {
      try {
        const mode = isSameVersion && !projection.mustForget ? 'skipping' : whole;

        const replayed = await tx.withSavepoint((inner) =>
          rebuildProjection(inner, keyRing, projection, mode),
        );

        rebuilt.push({
          owner: projection.owner,
          name: projection.name,
          throughSeq: replayed.throughSeq,
        });

        const skipped = replayed.skipped;

        ledger.set(key, {
          owner: projection.owner,
          name: projection.name,
          version: String(projection.version),
          stale: skipped === null ? 0 : 1,
        });

        if (skipped !== null) {
          tx.queueCommitHook(() => {
            onMarked({ name: `${projection.owner}.${projection.name}`, reason: skipped });
          });
        }
      } catch (error) {
        const eventID =
          error instanceof ReplayError || error instanceof DamagedRecordError
            ? error.eventID
            : null;

        const detail = error instanceof Error ? error.message : String(error);

        return { kind: 'failed', owner: projection.owner, name: projection.name, eventID, detail };
      }
    }
  }

  return { kind: 'synced', rebuilt };
}

function findDuplicateProjection(
  projections: readonly BoundProjection[],
): BoundProjection | undefined {
  const seen = new Set<string>();

  return projections.find((projection) => {
    const key = JSON.stringify([projection.owner, projection.name]);
    const repeated = seen.has(key);

    seen.add(key);

    return repeated;
  });
}

function hasSeveralReaders(projections: readonly BoundProjection[]): boolean {
  let first: string | undefined;

  for (const projection of projections) {
    if (projection.kinds.length === 0) {
      continue;
    }

    const key = toLedgerKey(projection);

    first ??= key;

    if (first !== key) {
      return true;
    }
  }

  return false;
}

// SQLite binds text as UTF-8, replacing an unpaired surrogate.
function toLedgerKey(projection: BoundProjection): string {
  return JSON.stringify([projection.owner.toWellFormed(), projection.name.toWellFormed()]);
}
