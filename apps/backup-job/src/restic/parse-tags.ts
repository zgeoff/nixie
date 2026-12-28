import { isOneOf } from '@zgeoff/std';
import type { SnapshotMark } from '../types.ts';

const REASONS = ['schedule', 'forget', 'asked'] as const;

// The mark that the tags hold, or null for a snapshot that lacks part of it, has a part twice, or
// lacks a line of history.
export function parseTags(tags: readonly string[]): SnapshotMark | null {
  const publishes = tags.filter((tag) => /^(?:paired-)?publish-/u.test(tag));
  const publish = findNumber(publishes, /^(?:paired-)?publish-(?<value>\d+)$/u);
  const logSeq = findNumber(tags, /^seq-(?<value>\d+)$/u);
  const set = findNumber(tags, /^set-(?<value>\d+)$/u);
  const copyID = findText(tags, /^copy-(?<value>.+)$/u);
  const why = findText(tags, /^why-(?<value>.+)$/u);

  const lines = tags
    .flatMap((tag) => {
      const found = /^line-(?<index>\d+)-(?<fromSeq>\d+)-(?<lineID>.+)$/u.exec(tag);
      const lineID = found?.[3];

      return lineID === undefined
        ? []
        : [{ index: Number(found?.[1]), fromSeq: Number(found?.[2]), lineID }];
    })
    .toSorted((left, right) => left.index - right.index);

  const isWhole = lines.length > 0 && lines.every((line, index) => line.index === index);

  return publishes.length !== 1 ||
    publish === null ||
    logSeq === null ||
    set === null ||
    copyID === null ||
    why === null ||
    !isOneOf(why, REASONS) ||
    !isWhole
    ? null
    : {
        publish,
        ...(publishes[0]?.startsWith('paired-') === true ? { paired: true as const } : {}),
        logSeq,
        copyID,
        set,
        why,
        lines: lines.map((line) => ({ lineID: line.lineID, fromSeq: line.fromSeq })),
      };
}

function findNumber(tags: readonly string[], pattern: RegExp): number | null {
  const found = findText(tags, pattern);
  const value = Number(found);

  return found === null || !Number.isSafeInteger(value) ? null : value;
}

// The one value of the pattern in the tags, or null for none or more than one.
function findText(tags: readonly string[], pattern: RegExp): string | null {
  const [found, ...more] = tags.flatMap((tag) => pattern.exec(tag)?.[1] ?? []);

  return found === undefined || more.length > 0 ? null : found;
}
