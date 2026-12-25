import { MEMORY_SUBJECTS } from '../constants.ts';
import type { LabelRow } from '../items/read-label-rows.ts';
import type { MemorySubject, Provenance } from '../types.ts';
import { compareFolded } from './collect-topic-rows.ts';

export interface TopicCount {
  readonly topic: string;
  readonly subject: MemorySubject;

  // The user's own only when each item under the topic is.
  readonly provenance: Provenance;
  readonly count: number;
}

// One entry for each whole topic, sub-topics apart, by subject and then by name. The rows come the
// newest first.
export function collectTopicCounts(rows: readonly LabelRow[]): readonly TopicCount[] {
  return MEMORY_SUBJECTS.flatMap((subject) => {
    const groups = Map.groupBy(
      rows.filter((row) => row.subject === subject),
      (row) => row.topic.toLowerCase(),
    );

    return [...groups.values()]
      .map((group) => ({
        topic: group[0]?.topic ?? '',
        subject,
        provenance: group.some((row) => row.provenance === 'untrusted')
          ? ('untrusted' as const)
          : ('owner' as const),
        count: group.length,
      }))
      .toSorted((left, right) => compareFolded(left.topic, right.topic));
  });
}
