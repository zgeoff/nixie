import type { DeclaredOwner, LedgerRow, MigrationPlan, MigrationStep, Refused } from '../types.ts';
import { parseStatementText } from './parse-statement-text.ts';
import type { StatementText } from './parse-statement-text.ts';
import { pickStatementRefusal } from './pick-statement-refusal.ts';

// Decides which declared migrations are still to run, from what the ledger recorded. Every check
// runs before any step, so a refusal leaves nothing half applied.
export function pickMigrationSteps(
  ledger: readonly LedgerRow[],
  declared: readonly DeclaredOwner[],
  objectNames: readonly string[],
): MigrationPlan;

export function pickMigrationSteps(
  ledger: readonly LedgerRow[],
  declared: readonly DeclaredOwner[],
  objectNames?: readonly string[],
): MigrationPlan | { kind: 'needs-names' };

export function pickMigrationSteps(
  ledger: readonly LedgerRow[],
  declared: readonly DeclaredOwner[],
  objectNames?: readonly string[],
): MigrationPlan | { kind: 'needs-names' } {
  const owners = new Set<string>();

  const steps: MigrationStep[] = [];

  for (const owner of declared) {
    const refusal = findOwnerRefusal(owner, owners);

    if (refusal !== undefined) {
      return refusal;
    }

    owners.add(owner.owner);

    const recorded = ledger
      .filter((row) => row.owner === owner.owner)
      .toSorted((left, right) => left.position - right.position);

    if (recorded.length === 0 && objectNames === undefined) {
      return { kind: 'needs-names' };
    }

    const pending = pickPendingSteps(owner, recorded, objectNames ?? []);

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

function findOwnerRefusal(owner: DeclaredOwner, owners: ReadonlySet<string>): Refused | undefined {
  const name = owner.owner;

  if (!OWNER_PATTERN.test(name)) {
    return {
      kind: 'refused',
      reason: 'malformed-owner',
      owner: name,
      detail: 'use lowercase letters and digits, starting with a letter',
    };
  }

  if (RESERVED_OWNERS.has(name)) {
    return {
      kind: 'refused',
      reason: 'reserved-owner',
      owner: name,
      detail: `${name} is reserved; pick another owner name`,
    };
  }

  if (owners.has(name)) {
    return {
      kind: 'refused',
      reason: 'duplicate-owner',
      owner: name,
      detail: 'two owners take this name; give each package its own',
    };
  }

  const names = new Set<string>();

  for (const revision of owner.revisions) {
    if (names.has(revision.migration.name)) {
      return {
        kind: 'refused',
        reason: 'duplicate-revision',
        owner: name,
        detail: `the migration name ${revision.migration.name} appears twice`,
      };
    }

    names.add(revision.migration.name);
  }

  return undefined;
}

function pickPendingSteps(
  owner: DeclaredOwner,
  recorded: readonly LedgerRow[],
  objectNames: readonly string[],
): { kind: 'pending'; steps: MigrationStep[] } | Refused {
  const name = owner.owner;
  const revisions = owner.revisions;

  if (recorded.length > revisions.length) {
    return {
      kind: 'refused',
      reason: 'database-ahead',
      owner: name,
      detail: `a newer release wrote this store: it holds ${String(recorded.length)} migrations of ${name}, and this release has ${String(revisions.length)}`,
    };
  }

  // Objects with no recorded migration mean the ledger was lost, and replaying would duplicate work.
  if (recorded.length === 0 && objectNames.some((object) => object.startsWith(`${name}_`))) {
    return {
      kind: 'refused',
      reason: 'untracked-schema',
      owner: name,
      detail: `objects named ${name}_* exist but the ledger records none of its migrations; restore the database from a backup`,
    };
  }

  for (const [position, row] of recorded.entries()) {
    const revision = revisions[position];

    if (
      row.position !== position ||
      revision === undefined ||
      revision.migration.name !== row.name ||
      revision.checksum !== row.checksum
    ) {
      return {
        kind: 'refused',
        reason: 'edited-revision',
        owner: name,
        detail: `migration ${String(position)} was applied as ${row.name} and is now declared as ${revision?.migration.name ?? 'nothing'} with different content; never edit, reorder or remove an applied migration, add a new one`,
      };
    }
  }

  const steps: MigrationStep[] = [];

  for (const [position, revision] of revisions.entries()) {
    if (position < recorded.length) {
      continue;
    }

    for (const [index, text] of revision.statements.entries()) {
      const refusal = findStatementRefusal(name, parseStatementText(text));

      if (refusal !== undefined) {
        return {
          ...refusal,
          detail: `${revision.migration.name} statement ${String(index)}: ${refusal.detail}`,
        };
      }
    }

    steps.push({
      owner: name,
      position,
      checksum: revision.checksum,
      migration: revision.migration,
    });
  }

  return { kind: 'pending', steps };
}

const DROP_KINDS: ReadonlySet<string> = new Set(['TABLE', 'INDEX', 'VIEW', 'TRIGGER']);

// The store compares the catalog around each migration, which can't see a drop that a later
// statement undoes with an identical create. A drop names its target, so it is checked here.
function findStatementRefusal(owner: string, statement: StatementText): Refused | undefined {
  const refusal = pickStatementRefusal(statement);

  if (refusal !== undefined) {
    return { kind: 'refused', reason: 'revision-failed', owner, detail: refusal };
  }

  const [first, second, ...rest] = statement.leading;

  if (first !== 'DROP' || second === undefined || !DROP_KINDS.has(second)) {
    return undefined;
  }

  // DROP TABLE [IF EXISTS] [schema.]name
  const nameAt = rest[0] === 'IF' ? 2 : 0;
  const hasSchema = rest[nameAt + 1] === '.';
  const schema = (hasSchema ? rest[nameAt] : undefined) ?? 'MAIN';
  const object = hasSchema ? rest[nameAt + 2] : rest[nameAt];

  if (schema === 'MAIN' && object?.startsWith(`${owner.toUpperCase()}_`) === true) {
    return undefined;
  }

  const named = object === undefined ? 'an object it does not name' : object.toLowerCase();

  return {
    kind: 'refused',
    reason: 'foreign-schema-change',
    owner,
    detail: `it drops ${named} in schema ${schema.toLowerCase()}; an owner changes only objects named ${owner}_* in main`,
  };
}
