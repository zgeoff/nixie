import type { IndexTopic } from './index-topic-output.ts';

// The items whose words the index shows, each once, so a forget of one finds each copy of the index.
export function listIndexItems(topics: readonly IndexTopic[]): readonly { itemID: string }[] {
  const shown = topics.flatMap((topic) => [
    ...topic.gists.map((held): string => held.itemID),
    ...(topic.subTopics ?? []).map((sub): string => sub.itemID),
  ]);

  return [...new Set(shown)].map((itemID) => ({ itemID }));
}
