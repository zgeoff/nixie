import { readOwnerRevisions } from '@heynixie/storage';
import type { OwnerSchema } from '@heynixie/storage';

export async function readRevisionLines(
  owners: readonly OwnerSchema[],
): Promise<readonly string[]> {
  const revisions = await readOwnerRevisions(owners);

  return revisions.map(
    (revision) => `${revision.owner} ${revision.position} ${revision.name} ${revision.checksum}`,
  );
}
