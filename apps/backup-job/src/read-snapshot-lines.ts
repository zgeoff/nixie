import { pickPairIssue } from '@heynixie/backup-set';
import { pickNewestKeys } from './fetch/pick-pair.ts';
import type { Repositories, Snapshot, SnapshotMark } from './types.ts';

// One line of JSON for each backup, the data first, and in each repository the oldest first. It leaves
// out what a fetch would refuse, such as data from after the hour that nixie was restored to.
export async function readSnapshotLines(repositories: Repositories): Promise<readonly string[]> {
  const [data, keys] = await Promise.all([
    repositories.data.listSnapshots(),
    repositories.keys.listSnapshots(),
  ]);

  const newestKeys = pickNewestKeys(keys);

  return newestKeys === null
    ? []
    : [
        ...formatSnapshotLines('data', data, newestKeys.mark),
        ...formatSnapshotLines('keys', [newestKeys], newestKeys.mark),
      ];
}

function formatSnapshotLines(
  repository: 'data' | 'keys',
  snapshots: readonly Snapshot[],
  keys: SnapshotMark,
): readonly string[] {
  return snapshots
    .flatMap((snapshot) =>
      snapshot.mark === null || snapshot.isUnfinished || pickPairIssue(snapshot.mark, keys) !== null
        ? []
        : [{ snapshotID: snapshot.snapshotID, mark: snapshot.mark }],
    )
    .toSorted((left, right) => left.mark.takenAtMs - right.mark.takenAtMs)
    .map((snapshot) =>
      JSON.stringify({
        repository,
        snapshotID: snapshot.snapshotID,
        time: new Date(snapshot.mark.takenAtMs).toISOString(),
        set: snapshot.mark.set,
        why: snapshot.mark.why,
      }),
    );
}
