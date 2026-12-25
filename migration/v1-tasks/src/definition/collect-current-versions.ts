import type { V1TaskSource, V1VersionRow } from '../types';

// The version that each definition is at: the one its change in force names, or else the newest that v1
// stored.
export function collectCurrentVersions(
  source: Pick<V1TaskSource, 'versions' | 'changes'>,
): readonly V1VersionRow[] {
  const newest = new Map(source.versions.map((row) => [row.definition_id, row]));

  const inForce = source.changes.filter((change) => change.state === 'in_force');

  const changed = new Map(inForce.map((change) => [change.definition_id, change.definition_hash]));

  return [...newest.values()].map((last) => {
    const hash = changed.get(last.definition_id) ?? last.definition_hash;

    return source.versions.find((version) => version.definition_hash === hash) ?? last;
  });
}
