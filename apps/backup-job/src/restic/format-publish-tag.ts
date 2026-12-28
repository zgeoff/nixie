import type { SnapshotMark } from '../types.ts';

// Retention protects the newest data even if the clock moved back.
export function formatPublishTag(mark: SnapshotMark): string {
  return `${mark.paired === true ? 'paired-' : ''}publish-${String(mark.publish)}`;
}
