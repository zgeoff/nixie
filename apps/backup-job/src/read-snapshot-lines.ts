import type { Repositories, Snapshot } from './types.ts';

// One line of JSON for each backup, the data first, and in each repository the oldest first. A
// snapshot that a fetch would refuse as no backup is left out.
export async function readSnapshotLines(repositories: Repositories): Promise<readonly string[]> {
  const [data, keys] = await Promise.all([
    repositories.data.listSnapshots(),
    repositories.keys.listSnapshots(),
  ]);

  return [...formatSnapshotLines('data', data), ...formatSnapshotLines('keys', keys)];
}

function formatSnapshotLines(
  repository: 'data' | 'keys',
  snapshots: readonly Snapshot[],
): readonly string[] {
  return snapshots
    .flatMap((snapshot) =>
      snapshot.mark === null || snapshot.isUnfinished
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
