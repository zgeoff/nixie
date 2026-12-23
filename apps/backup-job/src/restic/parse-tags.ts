import type { SnapshotMark } from '../types.ts';

// The mark that the tags hold, or null for a snapshot that lacks part of it, has a part twice, or
// lacks a line of history.
export function parseTags(tags: readonly string[]): SnapshotMark | null {
  const publish = findNumber(tags, /^publish-(?<value>\d+)$/u);
  const logSeq = findNumber(tags, /^seq-(?<value>\d+)$/u);

  const [copyID, ...moreCopies] = tags.flatMap(
    (tag) => /^copy-(?<value>.+)$/u.exec(tag)?.[1] ?? [],
  );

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

  return publish === null ||
    logSeq === null ||
    copyID === undefined ||
    moreCopies.length > 0 ||
    !isWhole
    ? null
    : {
        publish,
        logSeq,
        copyID,
        lines: lines.map((line) => ({ lineID: line.lineID, fromSeq: line.fromSeq })),
      };
}

function findNumber(tags: readonly string[], pattern: RegExp): number | null {
  const [found, ...more] = tags.flatMap((tag) => pattern.exec(tag)?.[1] ?? []);
  const value = Number(found);

  return found === undefined || more.length > 0 || !Number.isSafeInteger(value) ? null : value;
}
