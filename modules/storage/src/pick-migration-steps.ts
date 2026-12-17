import { buildRevisionChecksum } from './build-revision-checksum.ts';
import type { LedgerRow, MigrationPlan, MigrationStep, Schema } from './types.ts';

// Decides which declared revisions are still to run, from what the ledger recorded. Every check
// runs before any step, so a refusal leaves nothing half applied.
export function pickMigrationSteps(
  ledger: readonly LedgerRow[],
  schemas: readonly Schema[],
  objectNames: readonly string[],
): MigrationPlan {
  const owners = new Set<string>();

  const steps: MigrationStep[] = [];

  for (const schema of schemas) {
    const refusal = findSchemaRefusal(schema, owners);

    if (refusal !== undefined) {
      return refusal;
    }

    owners.add(schema.owner);

    const recorded = ledger
      .filter((row) => row.owner === schema.owner)
      .toSorted((left, right) => left.position - right.position);

    const pending = pickPendingSteps(schema, recorded, objectNames);

    if (pending.kind === 'refused') {
      return pending;
    }

    steps.push(...pending.steps);
  }

  const dormant = [...new Set(ledger.map((row) => row.owner))]
    .filter((owner) => !owners.has(owner))
    .toSorted();

  return { kind: 'plan', steps, dormant };
}

const OWNER_PATTERN = /^[a-z][a-z0-9]*$/u;

const RESERVED_OWNERS: ReadonlySet<string> = new Set(['storage', 'sqlite']);

function findSchemaRefusal(schema: Schema, owners: ReadonlySet<string>): MigrationPlan | undefined {
  const owner = schema.owner;

  if (!OWNER_PATTERN.test(owner)) {
    return {
      kind: 'refused',
      reason: 'malformed-owner',
      owner,
      detail: 'use lowercase letters and digits, starting with a letter',
    };
  }

  if (RESERVED_OWNERS.has(owner)) {
    return {
      kind: 'refused',
      reason: 'reserved-owner',
      owner,
      detail: `${owner} is reserved; pick another owner name`,
    };
  }

  if (owners.has(owner)) {
    return {
      kind: 'refused',
      reason: 'duplicate-owner',
      owner,
      detail: 'two schemas declare this owner; give each feature its own',
    };
  }

  const names = new Set<string>();

  for (const revision of schema.revisions) {
    if (names.has(revision.name)) {
      return {
        kind: 'refused',
        reason: 'duplicate-revision',
        owner,
        detail: `the revision name ${revision.name} appears twice`,
      };
    }

    names.add(revision.name);
  }

  return undefined;
}

function pickPendingSteps(
  schema: Schema,
  recorded: readonly LedgerRow[],
  objectNames: readonly string[],
): { kind: 'pending'; steps: MigrationStep[] } | Extract<MigrationPlan, { kind: 'refused' }> {
  const owner = schema.owner;
  const revisions = schema.revisions;

  if (recorded.length > revisions.length) {
    return {
      kind: 'refused',
      reason: 'database-ahead',
      owner,
      detail: `the database has ${recorded.length} revisions and this build declares ${revisions.length}; run a build at least as new as the database`,
    };
  }

  // Objects with no recorded revision mean the ledger was lost, and replaying would duplicate work.
  if (recorded.length === 0 && objectNames.some((name) => name.startsWith(`${owner}_`))) {
    return {
      kind: 'refused',
      reason: 'untracked-schema',
      owner,
      detail: `objects named ${owner}_* exist but the ledger records none of its revisions; restore the database from a backup`,
    };
  }

  const checksums = revisions.map((revision) => buildRevisionChecksum(revision));

  for (const [position, row] of recorded.entries()) {
    const declared = revisions[position];
    const checksum = checksums[position];

    if (
      row.position !== position ||
      declared === undefined ||
      declared.name !== row.name ||
      checksum !== row.checksum
    ) {
      return {
        kind: 'refused',
        reason: 'edited-revision',
        owner,
        detail: `revision ${position} was applied as ${row.name} and is now declared as ${declared?.name ?? 'nothing'} with different content; never edit, reorder or remove an applied revision, add a new one`,
      };
    }
  }

  const steps = revisions.slice(recorded.length).map((revision, index) => {
    const position = recorded.length + index;

    return {
      owner,
      position,
      name: revision.name,
      checksum: checksums[position] ?? '',
      statements: revision.statements,
    };
  });

  return { kind: 'pending', steps };
}
