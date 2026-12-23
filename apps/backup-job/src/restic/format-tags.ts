import type { SnapshotMark } from '../types.ts';

// The mark as tags, which a snapshot keeps with no change to its bytes. Each line of history carries
// its place, because restic promises no order.
export function formatTags(mark: SnapshotMark): readonly string[] {
  return [
    `publish-${String(mark.publish)}`,
    `seq-${String(mark.logSeq)}`,
    `copy-${mark.copyID}`,
    ...mark.lines.map(
      (line, index) => `line-${String(index)}-${String(line.fromSeq)}-${line.lineID}`,
    ),
  ];
}
