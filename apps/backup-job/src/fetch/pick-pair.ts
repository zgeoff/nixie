import { pickPairIssue } from '@heynixie/backup-set';
import type { Snapshot, SnapshotMark } from '../types.ts';

export interface MarkedSnapshot extends Snapshot {
  readonly mark: SnapshotMark;
}

export type PairRefusal =
  | 'no-key-snapshot'
  | 'no-data-of-publish'
  | 'duplicate-publish'
  | 'no-such-data-snapshot'
  | 'keys-older'
  | 'other-line';

export type PickedPair =
  | { readonly kind: 'picked'; readonly keys: MarkedSnapshot; readonly data: MarkedSnapshot }
  | { readonly kind: 'refused'; readonly reason: PairRefusal; readonly detail: string };

// A new snapshot opens only with its own keys. Older jobs replaced the keys after
// each publish, so only their data may need a later set of those keys.
export function pickPair(
  keySnapshots: readonly Snapshot[],
  dataSnapshots: readonly Snapshot[],
  dataSnapshotID: string | null,
): PickedPair {
  const keys = keySnapshots
    .filter((snapshot) => isMarked(snapshot))
    .filter((snapshot) => !snapshot.isUnfinished);

  const data = dataSnapshots
    .filter((snapshot) => isMarked(snapshot))
    .filter((snapshot) => !snapshot.isUnfinished);

  if (keys.length === 0) {
    return refuse('no-key-snapshot', 'the key repository holds no keys');
  }

  const candidates = data
    .filter((snapshot) => dataSnapshotID === null || snapshot.snapshotID === dataSnapshotID)
    .toSorted((left, right) => right.mark.publish - left.mark.publish);

  for (const candidate of candidates) {
    const matching = keys.filter((key) => isSameCopy(key.mark, candidate.mark));

    if (matching.length > 1) {
      return refuse(
        'duplicate-publish',
        `more than one key snapshot matches ${candidate.snapshotID}`,
      );
    }

    const [own] = matching;

    if (own !== undefined) {
      return dataSnapshotID === null
        ? pickOwnData(own, data)
        : { kind: 'picked', keys: own, data: candidate };
    }
  }

  // Only legacy data can need replacement keys, and only when its own keys are gone.
  const [legacy, next] = keys
    .filter((snapshot) => snapshot.mark.paired !== true)
    .toSorted((left, right) => right.mark.publish - left.mark.publish);

  const older = data.filter((snapshot) => snapshot.mark.paired !== true);

  if (legacy !== undefined && (dataSnapshotID === null || candidates[0]?.mark.paired !== true)) {
    if (next?.mark.publish === legacy.mark.publish) {
      return refuse(
        'duplicate-publish',
        'more than one key snapshot has the newest legacy publish number',
      );
    }

    return dataSnapshotID === null
      ? pickOwnData(legacy, older)
      : pickNamedData(legacy, older, dataSnapshotID);
  }

  if (dataSnapshotID !== null && candidates.length === 0) {
    return refuse(
      'no-such-data-snapshot',
      `the data repository holds no finished backup with the whole ID ${dataSnapshotID}`,
    );
  }

  return refuse('no-data-of-publish', 'no finished data snapshot matches its own keys');
}

function isMarked(snapshot: Snapshot): snapshot is MarkedSnapshot {
  return snapshot.mark !== null;
}

export function isSameCopy(left: SnapshotMark, right: SnapshotMark): boolean {
  return (
    left.publish === right.publish &&
    left.paired === right.paired &&
    left.copyID === right.copyID &&
    left.set === right.set &&
    left.logSeq === right.logSeq &&
    left.why === right.why &&
    left.lines.length === right.lines.length &&
    left.lines.every(
      (line, index) =>
        line.lineID === right.lines[index]?.lineID && line.fromSeq === right.lines[index]?.fromSeq,
    )
  );
}

function refuse(reason: PairRefusal, detail: string): PickedPair {
  return { kind: 'refused', reason, detail };
}

function pickOwnData(keys: MarkedSnapshot, data: readonly MarkedSnapshot[]): PickedPair {
  const [own, ...others] = data.filter((snapshot) => isSameCopy(snapshot.mark, keys.mark));
  const publish = String(keys.mark.publish);

  if (own === undefined) {
    return refuse(
      'no-data-of-publish',
      `no data has the number of the newest keys, ${publish}; ${formatFitting(keys, data)}`,
    );
  }

  return others.length === 0
    ? { kind: 'picked', keys, data: own }
    : refuse(
        'duplicate-publish',
        `data snapshots ${[own, ...others].map((snapshot) => snapshot.snapshotID).join(' and ')} both have the number ${publish}; name one with --data-snapshot`,
      );
}

function formatFitting(keys: MarkedSnapshot, data: readonly MarkedSnapshot[]): string {
  const [best] = data
    .filter(
      (snapshot) =>
        snapshot.mark.publish !== keys.mark.publish || isSameCopy(snapshot.mark, keys.mark),
    )
    .filter((snapshot) => pickPairIssue(snapshot.mark, keys.mark) === null)
    .toSorted((left, right) => right.mark.publish - left.mark.publish);

  return best === undefined
    ? 'no data fits them'
    : `the newest data that they fit is --data-snapshot ${best.snapshotID}`;
}

function pickNamedData(
  keys: MarkedSnapshot,
  data: readonly MarkedSnapshot[],
  dataSnapshotID: string,
): PickedPair {
  const named = data.find((snapshot) => snapshot.snapshotID === dataSnapshotID);

  if (named === undefined) {
    return refuse(
      'no-such-data-snapshot',
      `the data repository holds no finished backup with the whole ID ${dataSnapshotID}; ${formatFitting(keys, data)}`,
    );
  }

  if (named.mark.publish === keys.mark.publish && !isSameCopy(named.mark, keys.mark)) {
    return refuse(
      'no-data-of-publish',
      'the data and keys with that number identify different copies',
    );
  }

  const issue = pickPairIssue(named.mark, keys.mark);

  return issue === null
    ? { kind: 'picked', keys, data: named }
    : refuse(issue, `the newest keys don't fit ${dataSnapshotID}; ${formatFitting(keys, data)}`);
}
