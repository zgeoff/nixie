import type { Manifest, StagedSet } from '@heynixie/backup-set';
import type { NumberedSet } from '../types.ts';

// A crash came between the set's marker and its record.
interface RecordStep {
  readonly kind: 'record';
  readonly manifest: Manifest;
}

// The job answered for the set.
interface ReceiveStep {
  readonly kind: 'receive';
  readonly recorded: NumberedSet;
  readonly receipt: string;
}

// The set waited, but the job can no longer publish it.
interface WithdrawStep {
  readonly kind: 'withdraw';
  readonly recorded: NumberedSet;
}

// Nothing waits for the set any more.
interface RemoveStep {
  readonly kind: 'remove';
  readonly set: number;

  // A whole set that was never recorded goes below the floor first, so the job can't publish it
  // meanwhile.
  readonly isBelowFloor: boolean;
}

export type FolderStep = RecordStep | ReceiveStep | WithdrawStep | RemoveStep;

// What to do about each difference between the folder and the record of the sets.
export function collectFolderSteps(
  found: readonly StagedSet[],
  recorded: readonly NumberedSet[],
  lineID: string | null,
  floor: number,
): readonly FolderStep[] {
  const byNumber = new Map(recorded.map((set) => [set.set, set]));
  const inFolder = new Set(found.map((set) => set.set));

  return [
    ...found.flatMap((set) => collectSetSteps(set, byNumber.get(set.set) ?? null, lineID, floor)),
    ...recorded
      .filter((set) => set.state === 'staged' && !inFolder.has(set.set))
      .map((set) => ({ kind: 'withdraw', recorded: set }) as const),
  ];
}

function collectSetSteps(
  found: StagedSet,
  recorded: NumberedSet | null,
  lineID: string | null,
  floor: number,
): readonly FolderStep[] {
  const remove = { kind: 'remove', set: found.set, isBelowFloor: false } as const;

  if (recorded === null) {
    const manifest = found.manifest;

    // Another line of history staged it, such as the store that a restore replaced.
    const isOwn = lineID !== null && manifest?.lines.at(-1)?.lineID === lineID;

    return manifest !== null && isOwn
      ? [{ kind: 'record', manifest }]
      : [{ ...remove, isBelowFloor: manifest !== null }];
  }

  if (recorded.state !== 'staged') {
    return [remove];
  }

  if (found.receipt !== null) {
    return [{ kind: 'receive', recorded, receipt: found.receipt }];
  }

  // Older releases could stop after raising the floor but before recording the withdrawal.
  return found.manifest === null || found.set <= floor
    ? [{ kind: 'withdraw', recorded }, remove]
    : [];
}
