import type { Topic } from '../../components/topic-list/topic-list.tsx';
import type { RememberedMemory } from './types.ts';

// the topics by the first part of their path, the fullest first
export function collectTopics(memories: readonly RememberedMemory[]): Topic[] {
  return collectCounts(memories.map((memory) => memory.topic.split('/')[0] ?? ''));
}

// one topic, then the ones inside it
export function collectTopicsInside(memories: readonly RememberedMemory[], topic: string): Topic[] {
  const [parent = ''] = topic.split('/');
  const inside = memories.filter((memory) => isInTopic(memory.topic, parent));

  const children = collectCounts(
    inside.map((memory) => memory.topic).filter((path) => path !== parent),
  );

  return [
    { count: inside.length, id: parent, name: parent },
    ...children.map((child) => ({
      count: child.count,
      id: child.id,
      isInside: true,
      name: child.id.slice(parent.length + 1),
    })),
  ];
}

export function isInTopic(path: string, topic: string): boolean {
  return path === topic || path.startsWith(`${topic}/`);
}

function collectCounts(topics: readonly string[]): Topic[] {
  const counts = new Map<string, number>();

  for (const topic of topics) {
    counts.set(topic, (counts.get(topic) ?? 0) + 1);
  }

  return [...counts]
    .map(([id, count]) => ({ count, id, name: id }))
    .toSorted((first, second) => second.count - first.count || first.id.localeCompare(second.id));
}
