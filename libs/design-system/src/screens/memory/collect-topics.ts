import type { TopicCount } from '../../components/types.ts';
import type { RememberedMemory } from './types.ts';

// the topics by the first part of their path, the fullest first
export function collectTopics(memories: readonly RememberedMemory[]): TopicCount[] {
  const counts = new Map<string, number>();

  for (const memory of memories) {
    const topic = memory.topic.split('/')[0] ?? '';

    counts.set(topic, (counts.get(topic) ?? 0) + 1);
  }

  return [...counts]
    .map(([id, count]) => ({ count, id, name: id }))
    .toSorted((first, second) => second.count - first.count || first.id.localeCompare(second.id));
}
