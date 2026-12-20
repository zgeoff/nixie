import type { DeclaredOwner, DeclaredRevision, OwnerSchema, Refused } from '../types.ts';
import { readDeclaredRevision } from './read-declared-revision.ts';

// Reads each migration's SQL without a database. A migration whose dry run throws, or compiles
// differently on a second run, is refused before anything runs.
export async function readDeclaredOwners(
  owners: readonly OwnerSchema[],
): Promise<{ readonly kind: 'declared'; readonly owners: DeclaredOwner[] } | Refused> {
  const declared: DeclaredOwner[] = [];

  for (const owner of owners) {
    const revisions: DeclaredRevision[] = [];

    for (const migration of owner.migrations) {
      try {
        const revision = await readDeclaredRevision(migration);

        revisions.push(revision);
      } catch (error) {
        return {
          kind: 'refused',
          reason: 'revision-failed',
          owner: owner.name,
          detail: `${migration.name}: ${error instanceof Error ? error.message : String(error)}`,
        };
      }
    }

    declared.push({ owner: owner.name, revisions });
  }

  return { kind: 'declared', owners: declared };
}
