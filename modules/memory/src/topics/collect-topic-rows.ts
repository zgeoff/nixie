import type { LabelRow } from '../items/read-label-rows.ts';
import type { MemorySubject } from '../types.ts';
import { groupBySubject } from './group-by-subject.ts';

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
  readonly subject: MemorySubject;
  readonly about: string | null;
  readonly name: string;

  // every item under the topic, and those filed under the topic itself, the newest first
  readonly gists: readonly TopicGist[];
  readonly directGists: readonly TopicGist[];
  readonly subTopics: readonly SubTopic[];
}

// Each topic of the first level with its sub-topics, by subject and then by name. The rows come the
// newest first. A topic belongs to one subject, so two subjects never share a row, and it goes by the
// spelling of its newest item.
export function collectTopicRows(rows: readonly LabelRow[]): readonly TopicRow[] {
  return groupBySubject(rows).flatMap((under) => {
    const groups = Map.groupBy(under.held, (row) => splitTopic(row.topic).root.toLowerCase());

    return [...groups.values()]
      .map((group) => buildTopicRow(under, group))
      .toSorted((left, right) => compareFolded(left.name, right.name));
  });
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
  about: Pick<TopicRow, 'subject' | 'about'>,
  group: readonly LabelRow[],
): TopicRow {
  const subs = Map.groupBy(
    group.filter((row) => splitTopic(row.topic).sub !== null),
    (row) => (splitTopic(row.topic).sub ?? '').toLowerCase(),
  );

  return {
    subject: about.subject,
    about: about.about,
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
