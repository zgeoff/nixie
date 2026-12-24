import type { SnapshotMark } from '../types.ts';
import { formatPublishTag } from './format-publish-tag.ts';

// The mark but its time as tags, which a snapshot keeps with no change to its bytes. Each line of history carries
// its place, because restic promises no order.
export function formatTags(mark: SnapshotMark): readonly string[] {
  return [
    formatPublishTag(mark.publish),
    `seq-${String(mark.logSeq)}`,
    `copy-${mark.copyID}`,
    `set-${String(mark.set)}`,
    `why-${mark.why}`,
    ...mark.lines.map(
      (line, index) => `line-${String(index)}-${String(line.fromSeq)}-${line.lineID}`,
    ),
  ];
}
