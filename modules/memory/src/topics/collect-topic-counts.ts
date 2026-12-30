import type { LabelRow } from '../items/read-label-rows.ts';
import type { MemorySubject } from '../types.ts';
import { compareFolded } from './collect-topic-rows.ts';
import { groupBySubject } from './group-by-subject.ts';

export interface TopicCount {
  readonly topic: string;
  readonly subject: MemorySubject;
  readonly about?: string;
  readonly count: number;
}

// One entry for each whole topic, sub-topics apart, by subject and then by name. The rows come the
// newest first.
export function collectTopicCounts(rows: readonly LabelRow[]): readonly TopicCount[] {
  return groupBySubject(rows).flatMap((under) => {
    const groups = Map.groupBy(under.held, (row) => row.topic.toLowerCase());
    const about = under.about === null ? {} : { about: under.about };

    return [...groups.values()]
      .map((group) => toCount(under.subject, about, group))
      .toSorted((left, right) => compareFolded(left.topic, right.topic));
  });
}

function toCount(
  subject: MemorySubject,
  about: Pick<TopicCount, 'about'>,
  group: readonly LabelRow[],
): TopicCount {
  return { topic: group[0]?.topic ?? '', subject, ...about, count: group.length };
}
