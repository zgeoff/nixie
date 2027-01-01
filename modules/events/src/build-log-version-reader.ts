import { readEventMigrationPlan } from './migrations/read-event-migration-plan.ts';
import { readProjectionVersions } from './projections/read-projection-versions.ts';
import type { BoundProjection, EventLog, OwnedEventMigrations } from './types.ts';

export function buildLogVersionReader(
  projections: readonly BoundProjection[],
  migrations: readonly OwnedEventMigrations[],
): Pick<EventLog, 'readProjectionVersions' | 'readMigrationRefusal'> {
  return {
    readProjectionVersions: (tx) => readProjectionVersions(tx, projections),
    readMigrationRefusal: async (tx) => {
      const plan = await readEventMigrationPlan(tx, migrations);

      return plan.kind === 'refused' ? plan : null;
    },
  };
}
