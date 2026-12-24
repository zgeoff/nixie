import { MEMORY_SUBJECTS, PROVENANCES } from '../constants.ts';
import type { LabelRow } from '../items/read-label-rows.ts';
import type { MemorySubject, Provenance } from '../types.ts';

export interface TopicGist {
  readonly itemID: string;
  readonly shortID: string;
  readonly gist: string;
}

interface SubTopic {
  readonly name: string;

  // the newest first
  readonly gists: readonly TopicGist[];
}

export interface TopicRow {
  readonly provenance: Provenance;
  readonly subject: MemorySubject;
  readonly name: string;

  // every item under the topic, and those filed under the topic itself, the newest first
  readonly gists: readonly TopicGist[];
  readonly directGists: readonly TopicGist[];
  readonly subTopics: readonly SubTopic[];
}

// Each topic of the first level with its sub-topics, by where its items came from, then by subject and
// name. The rows come the newest first. A row holds the items of one provenance and one subject alone,
// and goes by the spelling of its newest item.
export function collectTopicRows(rows: readonly LabelRow[]): readonly TopicRow[] {
  return PROVENANCES.flatMap((provenance) =>
    MEMORY_SUBJECTS.flatMap((subject) => {
      const groups = Map.groupBy(
        rows.filter((row) => row.provenance === provenance && row.subject === subject),
        (row) => splitTopic(row.topic).root.toLowerCase(),
      );

      return [...groups.values()]
        .map((group) => buildTopicRow({ provenance, subject }, group))
        .toSorted((left, right) => compareFolded(left.name, right.name));
    }),
  );
}

export function compareFolded(left: string, right: string): number {
  const foldedLeft = left.toLowerCase();
  const foldedRight = right.toLowerCase();

  if (foldedLeft === foldedRight) {
    return 0;
  }

  return foldedLeft < foldedRight ? -1 : 1;
}

// A sub-topic is everything after the first slash.
function splitTopic(topic: string): { readonly root: string; readonly sub: string | null } {
  const slash = topic.indexOf('/');

  return slash === -1
    ? { root: topic, sub: null }
    : { root: topic.slice(0, slash), sub: topic.slice(slash + 1) };
}

function buildTopicRow(
  kind: Pick<TopicRow, 'provenance' | 'subject'>,
  group: readonly LabelRow[],
): TopicRow {
  const subs = Map.groupBy(
    group.filter((row) => splitTopic(row.topic).sub !== null),
    (row) => (splitTopic(row.topic).sub ?? '').toLowerCase(),
  );

  return {
    ...kind,
    name: splitTopic(group[0]?.topic ?? '').root,
    gists: group.map((row) => toGist(row)),
    directGists: group
      .filter((row) => splitTopic(row.topic).sub === null)
      .map((row) => toGist(row)),
    subTopics: [...subs.values()]
      .map((held) => ({
        name: splitTopic(held[0]?.topic ?? '').sub ?? '',
        gists: held.map((row) => toGist(row)),
      }))
      .toSorted((left, right) => compareFolded(left.name, right.name)),
  };
}

function toGist(row: LabelRow): TopicGist {
  return { itemID: row.itemID, shortID: row.shortID, gist: row.gist };
}
