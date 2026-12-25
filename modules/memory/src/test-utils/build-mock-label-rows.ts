import type { LabelRow } from '../items/read-label-rows.ts';
import { buildMockLabelRow } from './build-mock-label-row.ts';

// Items under one topic, the newest first, whose short IDs and gists count up.
export function buildMockLabelRows(topic: string, count: number): readonly LabelRow[] {
  return Array.from({ length: count }, (_, place) =>
    buildMockLabelRow({
      itemID: `${topic}-${place}`,
      shortID: `mem_${place}`,
      gist: `note ${place}`,
      topic,
    }),
  );
}
