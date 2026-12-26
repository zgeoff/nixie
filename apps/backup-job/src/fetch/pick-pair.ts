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

// The newest keys, with the data of the same publish, or with the data that the user names when the
// keys fit it. No older keys are kept, so no other pair opens.
export function pickPair(
  keySnapshots: readonly Snapshot[],
  dataSnapshots: readonly Snapshot[],
  dataSnapshotID: string | null,
): PickedPair {
  const keys = pickNewestKeys(keySnapshots);

  if (keys === null) {
    return refuse('no-key-snapshot', 'the key repository holds no keys');
  }

  const data = dataSnapshots
    .filter((snapshot) => isMarked(snapshot))
    .filter((snapshot) => !snapshot.isUnfinished);

  return dataSnapshotID === null
    ? pickOwnData(keys, data)
    : pickNamedData(keys, data, dataSnapshotID);
}

function refuse(reason: PairRefusal, detail: string): PickedPair {
  return { kind: 'refused', reason, detail };
}

export function pickNewestKeys(snapshots: readonly Snapshot[]): MarkedSnapshot | null {
  return (
    snapshots
      .filter((snapshot) => isMarked(snapshot))
      .toSorted((left, right) => right.mark.publish - left.mark.publish)[0] ?? null
  );
}

function isMarked(snapshot: Snapshot): snapshot is MarkedSnapshot {
  return snapshot.mark !== null;
}

function pickOwnData(keys: MarkedSnapshot, data: readonly MarkedSnapshot[]): PickedPair {
  // A number comes twice when a withdrawn set's data outlived its keys and the data couldn't be listed.
  const [own, ...others] = data.filter(
    (snapshot) =>
      snapshot.mark.publish === keys.mark.publish && snapshot.mark.copyID === keys.mark.copyID,
  );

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

  const issue = pickPairIssue(named.mark, keys.mark);

  return issue === null
    ? { kind: 'picked', keys, data: named }
    : refuse(issue, `the newest keys don't fit ${dataSnapshotID}; ${formatFitting(keys, data)}`);
}
