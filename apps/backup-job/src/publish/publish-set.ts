import { join } from 'node:path';
import { SET_FILES } from '@heynixie/backup-set';
import type { Manifest, Receipt } from '@heynixie/backup-set';
import { toSettledResult } from '@zgeoff/std';
import { isSameCopy } from '../fetch/pick-pair.ts';
import { RepositoryError } from '../types.ts';
import type { Repositories, Repository, Retention, Snapshot, SnapshotMark } from '../types.ts';

export interface PublishRequest {
  readonly folder: string;
  readonly manifest: Manifest;

  // The folder of nixie's files, which the data's snapshot reads in place. Null when they are in the
  // store.
  readonly filesDir: string | null;
  readonly retention: Retention;
}

const OTHER_KEYS_FAILURE =
  'the key repository holds the only keys to the backups of another nixie, or of a store you had before, so this set must not replace them; restore the newest of those backups to go on from it, or give the data and the keys new repositories to start afresh';

// Publish the data only after its keys are safe. Rotate only after the pair is complete.
export async function publishSet(
  repositories: Repositories,
  request: PublishRequest,
): Promise<Receipt> {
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
    paired: true,
    copyID: request.manifest.copyID,
    logSeq: request.manifest.logSeq,
    lines,
    set,
    why: request.manifest.why,
  };

  const keysWritten = await readFailure(() =>
    keys.writeFile(join(request.folder, SET_FILES.keys), SET_FILES.keys, mark),
  );

  if (keysWritten.kind === 'failed') {
    return fail(keysWritten.failure);
  }

  const keysID = keysWritten.value;

  // Two addresses can name one repository. Refuse before any data goes beside its keys.
  const listed = await readFailure(data.listSnapshots);

  if (listed.kind === 'failed') {
    return fail(listed.failure);
  }

  if (listed.value.some((snapshot) => snapshot.snapshotID === keysID)) {
    await keys.removeSnapshots([keysID]);

    return fail('the data and the keys go to one repository; give the keys one of their own');
  }

  const paths = [
    join(request.folder, SET_FILES.data),
    ...(request.filesDir === null ? [] : [request.filesDir]),
  ];

  const dataWritten = await readFailure(() => data.writePaths(paths, mark));

  if (dataWritten.kind === 'failed') {
    return fail(dataWritten.failure);
  }

  const finished = await readFailure(async () => {
    const expected = request.manifest.stagedFiles;

    if (expected !== undefined && request.filesDir !== null) {
      const names = await data.listFileNames(dataWritten.value, request.filesDir);

      const uploaded = new Set(names);

      if (uploaded.size !== expected.length || expected.some((name) => !uploaded.has(name))) {
        throw new RepositoryError('the uploaded files do not match the staged backup');
      }
    }

    await data.finishSnapshot(dataWritten.value);

    const listedKeys = await keys.listSnapshots();

    if (listedKeys.some((snapshot) => !isKeySnapshot(snapshot))) {
      throw new RepositoryError(
        'the key repository holds something else than keys, so nothing was removed; give the keys a repository of their own',
      );
    }

    if (hasOtherKeys(listedKeys, lines)) {
      throw new RepositoryError(OTHER_KEYS_FAILURE);
    }

    const own = listedKeys.find((snapshot) => snapshot.snapshotID === keysID);

    if (own?.mark === undefined || own.mark === null || !isSameCopy(own.mark, mark)) {
      throw new RepositoryError('the key repository did not keep the new keys');
    }

    await keys.check();

    await removeUnfinishedData(data, mark);

    // An older snapshot may hold the last copy of a file that this one lacks.
    // A legacy set reads live files that may have disappeared since the inventory was checked.
    const usesLiveFiles =
      request.manifest.hasFilesFolder && request.manifest.stagedFiles === undefined;

    if (!usesLiveFiles && !request.manifest.lacksFiles) {
      await data.removeOldSnapshots(request.retention, mark);

      await removeUnusedKeys(repositories, listedKeys, listed.value, mark);
    }
  });

  return finished.kind === 'failed'
    ? fail(finished.failure)
    : { format: 1, set, outcome: 'published', publish: mark.publish };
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

// One above the highest publish number in either repository.
async function readPublishNumber(
  repositories: Repositories,
  lines: Manifest['lines'],
): Promise<number> {
  const [inKeys, inData] = await Promise.all([
    repositories.keys.readSnapshots(),
    repositories.data.readSnapshots(),
  ]);

  const highest = pickHighest([...(inKeys ?? []), ...(inData ?? [])]);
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

// Removes the data that sets cut short left behind, once the set's own is listed as finished.
async function removeUnfinishedData(data: Repository, mark: SnapshotMark): Promise<void> {
  const listed = await data.listSnapshots();

  const isFinished = listed.some(
    (snapshot) =>
      !snapshot.isUnfinished && snapshot.mark !== null && isSameCopy(snapshot.mark, mark),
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

// Data retention decides which keys can go. Never rotate by key timestamps, which
// can fall in different retention periods from the data taken just after them.
async function removeUnusedKeys(
  repositories: Repositories,
  keys: readonly Snapshot[],
  before: readonly Snapshot[],
  newest: SnapshotMark,
): Promise<void> {
  const kept = await repositories.data.listSnapshots();

  if (
    !kept.some((data) => !data.isUnfinished && data.mark !== null && isSameCopy(data.mark, newest))
  ) {
    throw new RepositoryError('the data repository did not retain the new backup');
  }

  // Unknown tags can conceal a retained copy. Keep all the keys in that case.
  if (kept.some((data) => data.mark === null)) {
    return;
  }

  const keepsLegacy = kept.some((data) => data.mark?.paired !== true);

  const unused = keys.filter((key) => {
    const mark = key.mark;

    if (mark === null || mark.publish >= newest.publish) {
      return false;
    }

    if (mark.paired !== true) {
      return !keepsLegacy && before.some((data) => data.mark !== null && data.mark.paired !== true);
    }

    // A missing data snapshot may belong to a different repository. Remove a key
    // only when its data was here before this rotation and is gone afterwards.
    const matches = (data: Snapshot) => data.mark !== null && isSameCopy(mark, data.mark);

    return before.some((data) => matches(data)) && !kept.some((data) => matches(data));
  });

  await removeKeys(
    repositories.keys,
    unused.map((key) => key.snapshotID),
  );
}

// Verifies that storage actually removed the selected keys.
async function removeKeys(keys: Repository, snapshotIDs: readonly string[]): Promise<void> {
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
}
