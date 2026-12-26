import type { OwnerRevision, OwnerSchema } from '../types.ts';
import { readDeclaredRevision } from './read-declared-revision.ts';

// Reads each owner's migrations in order, with the checksum the store records for each, so a
// distribution can keep a snapshot and see a released migration change before any store opens.
// Throws, naming the owner and migration, on one that compiles differently on two runs.
export async function readOwnerRevisions(
  owners: readonly OwnerSchema[],
): Promise<readonly OwnerRevision[]> {
  const lines: OwnerRevision[] = [];

  for (const owner of owners) {
    for (const [position, migration] of owner.migrations.entries()) {
      const revision = await readRevisionNamed(owner.name, migration);

      lines.push({
        owner: owner.name,
        position,
        name: migration.name,
        checksum: revision.checksum,
      });
    }
  }

  return lines;
}

async function readRevisionNamed(owner: string, migration: OwnerSchema['migrations'][number]) {
  try {
    return await readDeclaredRevision(migration);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    throw new Error(`${owner} migration ${migration.name}: ${message}`, { cause: error });
  }
}
