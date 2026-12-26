import type { Repositories, Snapshot } from '../types.ts';

// One line of JSON for each snapshot of both repositories, the data first.
export async function readSnapshotLines(repositories: Repositories): Promise<readonly string[]> {
  const [data, keys] = await Promise.all([
    repositories.data.listSnapshots(),
    repositories.keys.listSnapshots(),
  ]);

  return [
    ...data.map((snapshot) => formatSnapshotLine('data', snapshot)),
    ...keys.map((snapshot) => formatSnapshotLine('key', snapshot)),
  ];
}

function formatSnapshotLine(repository: 'data' | 'key', snapshot: Snapshot): string {
  return JSON.stringify({
    repository,
    snapshotID: snapshot.snapshotID,
    time: new Date(snapshot.shippedAtMs).toISOString(),
    set: snapshot.mark?.set ?? null,
    why: snapshot.mark?.why ?? null,
    publish: snapshot.mark?.publish ?? null,
  });
}
