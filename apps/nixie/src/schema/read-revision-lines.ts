import type { OwnedEventMigrations } from '@heynixie/events';
import { readOwnerRevisions } from '@heynixie/storage';
import type { OwnerSchema } from '@heynixie/storage';

// The table migrations with their checksums, then the event migrations by name alone.
export async function readRevisionLines(
  owners: readonly OwnerSchema[],
  eventMigrations: readonly OwnedEventMigrations[],
): Promise<readonly string[]> {
  const revisions = await readOwnerRevisions(owners);

  return [
    ...revisions.map(
      (revision) => `${revision.owner} ${revision.position} ${revision.name} ${revision.checksum}`,
    ),
    ...eventMigrations.flatMap((owned) =>
      owned.migrations.map(
        (migration, position) => `${owned.owner} event ${position} ${migration.name}`,
      ),
    ),
  ];
}
