import type { EventMigrationRefusal, OwnedEventMigrations } from '../types.ts';
import type { EventMigrationStep, RecordedEventMigration } from './types.ts';

export type EventMigrationPlan =
  | { readonly kind: 'plan'; readonly steps: readonly EventMigrationStep[] }
  | EventMigrationRefusal;

// Decides which event migrations are still to run. An owner that isn't declared keeps its records for
// when it returns.
export function pickEventMigrationSteps(
  recorded: readonly RecordedEventMigration[],
  declared: readonly OwnedEventMigrations[],
): EventMigrationPlan {
  const steps: EventMigrationStep[] = [];

  for (const owned of declared) {
    const ran = recorded
      .filter((row) => row.owner === owned.owner)
      .toSorted((left, right) => left.position - right.position);

    const refusal = findListRefusal(owned) ?? findRecordRefusal(owned, ran);

    if (refusal !== undefined) {
      return refusal;
    }

    for (const [position, migration] of owned.migrations.entries()) {
      if (position >= ran.length) {
        steps.push({ owner: owned.owner, position, migration });
      }
    }
  }

  return { kind: 'plan', steps };
}

function findListRefusal(owned: OwnedEventMigrations): EventMigrationRefusal | undefined {
  const names = new Set<string>();

  for (const migration of owned.migrations) {
    if (names.has(migration.name)) {
      return buildInvalid(`${owned.owner} lists the event migration ${migration.name} twice`);
    }

    names.add(migration.name);

    const foreign = migration.kinds.find((kind) => !kind.startsWith(`${owned.owner}.`));

    if (foreign !== undefined) {
      return buildInvalid(
        `the event migration ${owned.owner}.${migration.name} names ${foreign}; an owner migrates only its own kinds`,
      );
    }
  }

  return undefined;
}

function buildInvalid(detail: string): EventMigrationRefusal {
  return { kind: 'refused', reason: 'invalid', detail };
}

function findRecordRefusal(
  owned: OwnedEventMigrations,
  ran: readonly RecordedEventMigration[],
): EventMigrationRefusal | undefined {
  if (ran.length > owned.migrations.length) {
    return {
      kind: 'refused',
      reason: 'newer',
      detail: `a newer release wrote this store: it holds ${String(ran.length)} event migrations of ${owned.owner}, and this release has ${String(owned.migrations.length)}`,
    };
  }

  for (const [position, row] of ran.entries()) {
    const name = owned.migrations[position]?.name;

    if (row.position !== position || row.name !== name) {
      return buildInvalid(
        `event migration ${String(row.position)} of ${owned.owner} ran as ${row.name} and is now ${name ?? 'missing'}; never rename, reorder or remove one that ran, add a new one`,
      );
    }
  }

  return undefined;
}
