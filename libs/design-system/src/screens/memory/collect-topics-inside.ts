import type { TopicCount } from '../../components/types.ts';
import { isInTopic } from './is-in-topic.ts';
import type { RememberedMemory } from './types.ts';

// The topic at the start of the path, then the ones inside it, the fullest first. Each count takes in
// the topics inside that one, as its list does.
export function collectTopicsInside(
  memories: readonly RememberedMemory[],
  topic: string,
): TopicCount[] {
  const [parent = ''] = topic.split('/');
  const paths = memories.map((memory) => memory.topic).filter((path) => isInTopic(path, parent));

  const children = [...new Set(paths)]
    .filter((path) => path !== parent)
    .map((id) => ({
      count: paths.filter((path) => isInTopic(path, id)).length,
      id,
      isInside: true,
      name: id.slice(parent.length + 1),
    }))
    .toSorted((first, second) => second.count - first.count || first.id.localeCompare(second.id));

  return [{ count: paths.length, id: parent, name: parent }, ...children];
}
