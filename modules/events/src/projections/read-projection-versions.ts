import type { ReadTransaction } from '@heynixie/storage';
import { EVENTS_OWNER } from '../log/events-owner.ts';
import type { BoundProjection, ProjectionVersions } from '../types.ts';
import { parseRecordedVersion } from './parse-recorded-version.ts';

export async function readProjectionVersions(
  tx: ReadTransaction,
  projections: readonly BoundProjection[],
): Promise<ProjectionVersions> {
  const rows = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_projections')
    .select(['owner', 'name', 'version'])
    .execute();

  const compared = projections.flatMap((projection) => {
    const row = rows.find(
      (candidate) => candidate.owner === projection.owner && candidate.name === projection.name,
    );

    return row === undefined ? [] : [{ projection, recorded: parseRecordedVersion(row.version) }];
  });

  for (const entry of compared) {
    const projection = entry.projection;
    const recorded = entry.recorded;

    if (recorded !== null && recorded > projection.version) {
      return {
        kind: 'newer',
        owner: projection.owner,
        name: projection.name,
        recorded,
        installed: projection.version,
      };
    }
  }

  const isSame = compared.every((entry) => entry.recorded === entry.projection.version);

  return { kind: isSame ? 'same' : 'changed' };
}
