import { join } from 'node:path';
import { SET_FILES } from '@heynixie/backup-set';
import type { Manifest, Receipt } from '@heynixie/backup-set';
import { toSettledResult } from '@zgeoff/std';
import { RepositoryError } from '../types.ts';
import type { Repositories, Retention, Snapshot, SnapshotMark } from '../types.ts';

export interface PublishRequest {
  readonly folder: string;
  readonly manifest: Manifest;

  // The folder of nixie's files, which the data's snapshot reads in place. Null when they are in the
  // store.
  readonly filesDir: string | null;
  readonly retention: Retention;

  // Whether nixie took the set back, because of a forget after its copy.
  readonly readIsWithdrawn: () => Promise<boolean>;
}

// Ships one set: the keys, then the data. Nothing older goes before the last look at whether nixie
// took the set back, so a set taken back removes its own snapshots alone, and gets no receipt.
export async function publishSet(
  repositories: Repositories,
  request: PublishRequest,
): Promise<Receipt | null> {
  const data = repositories.data;
  const keys = repositories.keys;
  const set = request.manifest.set;
  const fail = (failure: string): Receipt => ({ format: 1, set, outcome: 'failed', failure });

  const counted = await readFailure(() => readPublishNumber(repositories));

  if (counted.kind === 'failed') {
    return fail(counted.failure);
  }

  const mark: SnapshotMark = {
    publish: counted.value,
    copyID: request.manifest.copyID,
    logSeq: request.manifest.logSeq,
    lines: request.manifest.lines,
  };

  const keysWritten = await readFailure(() =>
    keys.writeFile(join(request.folder, SET_FILES.keys), SET_FILES.keys, mark),
  );

  if (keysWritten.kind === 'failed') {
    return fail(keysWritten.failure);
  }

  const isWithdrawnEarly = await request.readIsWithdrawn();

  if (isWithdrawnEarly) {
    await keys.removeSnapshots([keysWritten.value]);

    return null;
  }

  const paths = [
    join(request.folder, SET_FILES.data),
    ...(request.filesDir === null ? [] : [request.filesDir]),
  ];

  const dataWritten = await readFailure(() => data.writePaths(paths, mark));
  const isWithdrawn = await request.readIsWithdrawn();

  if (isWithdrawn) {
    await keys.removeSnapshots([keysWritten.value]);

    if (dataWritten.kind === 'done') {
      await data.removeSnapshots([dataWritten.value]);
    }

    return null;
  }

  const thinned =
    dataWritten.kind === 'failed'
      ? dataWritten
      : await readFailure(() => data.removeOldSnapshots(request.retention));

  // Also when the data failed, because the older keys still open what was forgotten.
  const cleared = await readFailure(() => removeOlderKeys(repositories, keysWritten.value));

  const failures = [thinned, cleared].flatMap((step) =>
    step.kind === 'failed' ? [step.failure] : [],
  );

  return failures.length === 0
    ? { format: 1, set, outcome: 'published', publish: mark.publish }
    : fail(failures.join('; '));
}

type Step<T> =
  | { readonly kind: 'done'; readonly value: T }
  | { readonly kind: 'failed'; readonly failure: string };

// What storage refuses goes into the receipt. Any other error is a fault of the job, and leaves the
// set to wait.
async function readFailure<T>(step: () => Promise<T>): Promise<Step<T>> {
  const settled = await toSettledResult(step());

  if (settled.status === 'fulfilled') {
    return { kind: 'done', value: settled.value };
  }

  if (settled.reason instanceof RepositoryError) {
    return { kind: 'failed', failure: settled.reason.message };
  }

  throw settled.reason;
}

// One above the highest in either repository, so no number comes twice. While the data can't be
// listed, the keys alone give it, because newer keys must still replace the older ones.
async function readPublishNumber(repositories: Repositories): Promise<number> {
  const [keySnapshots, listed] = await Promise.all([
    repositories.keys.open(),
    readFailure(repositories.data.open),
  ]);

  const inKeys = pickHighest(keySnapshots);

  if (listed.kind === 'failed' && inKeys === 0) {
    throw new RepositoryError(listed.failure);
  }

  const inData = listed.kind === 'done' ? pickHighest(listed.value) : 0;

  return Math.max(inKeys, inData) + 1;
}

function pickHighest(snapshots: readonly Snapshot[]): number {
  return Math.max(0, ...snapshots.map((snapshot) => snapshot.mark?.publish ?? 0));
}

async function removeOlderKeys(repositories: Repositories, newestID: string): Promise<void> {
  const keys = repositories.keys;

  const listed = await keys.listSnapshots();

  const olderIDs = listed.map((snapshot) => snapshot.snapshotID).filter((id) => id !== newestID);

  await keys.removeSnapshots(olderIDs);

  const left = await keys.listSnapshots();

  if (left.length !== 1 || left[0]?.snapshotID !== newestID) {
    throw new RepositoryError(
      `the key repository holds ${String(left.length)} snapshots after the older ones were removed`,
    );
  }

  await keys.check();
}
