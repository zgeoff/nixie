import { join } from 'node:path';
import { SET_FILES } from '@heynixie/backup-set';
import type { Manifest, Receipt } from '@heynixie/backup-set';
import { toSettledResult } from '@zgeoff/std';
import { RepositoryError } from '../types.ts';
import type { Repositories, Repository, Retention, Snapshot, SnapshotMark } from '../types.ts';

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
  const lines = request.manifest.lines;

  const counted = await readFailure(() => readPublishNumber(repositories, lines));

  if (counted.kind === 'failed') {
    return fail(counted.failure);
  }

  const mark: SnapshotMark = {
    publish: counted.value,
    copyID: request.manifest.copyID,
    logSeq: request.manifest.logSeq,
    lines,
    set,
    why: request.manifest.why,
    takenAtMs: request.manifest.stagedAtMs,
  };

  const keysWritten = await readFailure(() =>
    keys.writeFile(join(request.folder, SET_FILES.keys), SET_FILES.keys, mark),
  );

  if (keysWritten.kind === 'failed') {
    return fail(keysWritten.failure);
  }

  const keysID = keysWritten.value;

  // Two addresses can name one repository, where the removal of older keys would take the data too.
  const listed = await readFailure(data.listSnapshots);
  const isWithdrawnEarly = await removeWithdrawn(repositories, request, { keysID, dataID: null });

  if (isWithdrawnEarly) {
    return null;
  }

  if (listed.kind === 'done' && listed.value.some((snapshot) => snapshot.snapshotID === keysID)) {
    await keys.removeSnapshots([keysID]);

    return fail('the data and the keys go to one repository; give the keys one of their own');
  }

  const paths = [
    join(request.folder, SET_FILES.data),
    ...(request.filesDir === null ? [] : [request.filesDir]),
  ];

  // Nothing tells the repositories apart while the data's can't be listed.
  const dataWritten =
    listed.kind === 'failed' ? listed : await readFailure(() => data.writePaths(paths, mark));

  const dataID = dataWritten.kind === 'done' ? dataWritten.value : null;

  const isWithdrawn = await removeWithdrawn(repositories, request, { keysID, dataID });

  if (isWithdrawn) {
    return null;
  }

  // Before any older keys go, so a job killed here still leaves a pair that opens.
  const finished =
    dataWritten.kind === 'failed'
      ? dataWritten
      : await readFailure(() => data.finishSnapshot(dataWritten.value));

  // The older keys go also when the data failed, because they still open what was forgotten.
  const [thinned, cleared] = await Promise.all([
    finished.kind === 'failed'
      ? finished
      : readFailure(async () => {
          await removeUnfinishedData(data, mark);

          // An older snapshot may hold the last copy of a file that this one lacks.
          if (!request.manifest.lacksFiles) {
            await data.removeOldSnapshots(request.retention, mark);
          }
        }),
    readFailure(() => removeOlderKeys(repositories, { keysID, lines })),
  ]);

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

const OTHER_KEYS_FAILURE =
  'the key repository holds the only keys to the backups of another nixie, or of a store you had before, so this set must not replace them; restore the newest of those backups to go on from it, or give the data and the keys new repositories to start afresh';

// One above the highest in either repository. While the data can't be listed, the keys alone give it,
// because newer keys must still replace the older ones.
async function readPublishNumber(
  repositories: Repositories,
  lines: Manifest['lines'],
): Promise<number> {
  const [inKeys, listed] = await Promise.all([
    repositories.keys.readSnapshots(),
    readFailure(repositories.data.readSnapshots),
  ]);

  const inData = listed.kind === 'done' ? listed.value : [];
  const highest = pickHighest([...(inKeys ?? []), ...(inData ?? [])]);

  if (listed.kind === 'failed' && highest === 0) {
    throw new RepositoryError(listed.failure);
  }

  const backups = (inData ?? []).filter((snapshot) => !snapshot.isUnfinished);

  // At a mistyped address, new keys would pass for the only ones while the old ones stay.
  if ((inKeys ?? []).length === 0 && backups.length > 0) {
    throw new RepositoryError(
      'the data repository holds backups, but there are no keys at the address of theirs; correct the address, or give both new ones to start again',
    );
  }

  if (hasOtherKeys(inKeys ?? [], lines)) {
    throw new RepositoryError(OTHER_KEYS_FAILURE);
  }

  await Promise.all([
    inKeys === null ? repositories.keys.create() : null,
    inData === null ? repositories.data.create() : null,
  ]);

  return highest + 1;
}

function pickHighest(snapshots: readonly Snapshot[]): number {
  return Math.max(0, ...snapshots.map((snapshot) => snapshot.mark?.publish ?? 0));
}

// Whether keys are there whose store shares no line of history with these. A store restored from
// their backup shares one.
function hasOtherKeys(snapshots: readonly Snapshot[], lines: Manifest['lines']): boolean {
  const lineIDs = new Set(lines.map((line) => line.lineID));

  return snapshots
    .filter((snapshot) => isKeySnapshot(snapshot))
    .some((snapshot) => snapshot.mark?.lines.some((line) => lineIDs.has(line.lineID)) !== true);
}

function isKeySnapshot(snapshot: Snapshot): boolean {
  return snapshot.paths.join('\n') === `/${SET_FILES.keys}`;
}

interface OwnSnapshots {
  readonly keysID: string;
  readonly dataID: string | null;
}

// Removes the set's own snapshots when nixie took it back, and says whether it did. When it can't
// tell, it removes them too, because they may hold what was forgotten, and throws.
async function removeWithdrawn(
  repositories: Repositories,
  request: PublishRequest,
  own: OwnSnapshots,
): Promise<boolean> {
  const read = await toSettledResult(request.readIsWithdrawn());

  if (read.status === 'fulfilled' && !read.value) {
    return false;
  }

  // One that fails doesn't keep the other.
  const removals = await Promise.allSettled([
    removeKeys(repositories.keys, [own.keysID]),
    own.dataID === null ? null : repositories.data.removeSnapshots([own.dataID]),
  ]);

  const failed = [read, ...removals].find((step) => step.status === 'rejected');

  if (failed !== undefined) {
    throw failed.reason;
  }

  return true;
}

// Removes the snapshots, and resolves to the ones left. It throws unless every byte went, because the
// keys open what was forgotten.
async function removeKeys(
  keys: Repository,
  snapshotIDs: readonly string[],
): Promise<readonly Snapshot[]> {
  // With no snapshot to remove, a removal that was cut short may still have left the bytes of its keys.
  await (snapshotIDs.length === 0 ? keys.prune() : keys.removeSnapshots(snapshotIDs));

  // One after the other, because restic can stall for 5 seconds on two locks at once.
  const left = await keys.listSnapshots();
  const hasLeftovers = await keys.readHasLeftovers();

  if (hasLeftovers || left.some((snapshot) => snapshotIDs.includes(snapshot.snapshotID))) {
    throw new RepositoryError(
      'storage still holds keys that the job removed; let the job delete from the key repository',
    );
  }

  return left;
}

// Removes the data that sets cut short left behind, once the set's own is listed as finished.
async function removeUnfinishedData(data: Repository, mark: SnapshotMark): Promise<void> {
  const listed = await data.listSnapshots();

  const isFinished = listed.some(
    (snapshot) =>
      !snapshot.isUnfinished &&
      snapshot.mark?.publish === mark.publish &&
      snapshot.mark.copyID === mark.copyID,
  );

  if (!isFinished) {
    throw new RepositoryError('the data repository kept the new data marked as unfinished');
  }

  const unfinished = listed.filter((snapshot) => snapshot.isUnfinished);

  if (unfinished.length === 0) {
    return;
  }

  await data.removeSnapshots(unfinished.map((snapshot) => snapshot.snapshotID));

  // restic passes over a snapshot it can't read, and still reports success.
  const left = await data.listSnapshots();

  if (left.some((snapshot) => snapshot.isUnfinished)) {
    throw new RepositoryError('the data repository kept data of a set that was cut short');
  }
}

interface NewestKeys {
  readonly keysID: string;
  readonly lines: Manifest['lines'];
}

async function removeOlderKeys(repositories: Repositories, newest: NewestKeys): Promise<void> {
  const keys = repositories.keys;
  const newestID = newest.keysID;

  const listed = await keys.listSnapshots();

  if (listed.some((snapshot) => !isKeySnapshot(snapshot))) {
    throw new RepositoryError(
      'the key repository holds something else than keys, so nothing was removed; give the keys a repository of their own',
    );
  }

  // Another nixie can write its keys while this set ships.
  if (hasOtherKeys(listed, newest.lines)) {
    throw new RepositoryError(OTHER_KEYS_FAILURE);
  }

  const olderIDs = listed.map((snapshot) => snapshot.snapshotID).filter((id) => id !== newestID);

  const left = await removeKeys(keys, olderIDs);

  if (left.length !== 1 || left[0]?.snapshotID !== newestID) {
    throw new RepositoryError(
      `the key repository holds ${String(left.length)} snapshots after the older ones were removed`,
    );
  }

  await keys.check();
}
