import { match } from 'ts-pattern';
import type { Topic } from '../../components/topic-list/topic-list.tsx';
import { collectGroup } from './collect-group.ts';
import { collectTopics, collectTopicsInside, isInTopic } from './collect-topics.ts';
import { rankMemories } from './rank-memories.ts';
import type { Day, MemoryPlace, RememberedMemory } from './types.ts';

interface ListRequest {
  readonly memories: readonly RememberedMemory[];

  // the ID of a topic, or an empty string for every topic
  readonly narrowedTo: string;
  readonly place: MemoryPlace;
  readonly today: Day;
  readonly words: string;
}

export interface Listed {
  readonly memories: readonly RememberedMemory[];

  // how many more match and are put away
  readonly putAwayCount: number;
  readonly selectedID: string;
  readonly title: string;
  readonly topics: readonly Topic[];
}

const groupTitles = {
  ending: 'Ending this month',
  guesses: 'My own guesses',
  kept: 'Always on my mind',
  new: 'New this week',
  putAway: 'Put away',
  resting: 'Not used since October',
};

// what the page lists for the place the user is in, or for the words in the search box
export function collectListed(request: ListRequest): Listed {
  const words = request.words.trim();
  const known = request.memories.filter((memory) => !memory.isPutAway);

  if (words !== '') {
    const found = rankMemories(known, words);

    return {
      ...narrowList(found, request.narrowedTo),
      putAwayCount: rankMemories(request.memories, words).length - found.length,
      title: `About ${words}`,
    };
  }

  return match(request.place)
    .with({ kind: 'home' }, () => ({ ...narrowList(known, ''), putAwayCount: 0, title: '' }))
    .with({ kind: 'group' }, (place) => ({
      ...narrowList(
        sortNewest(collectGroup(request.memories, place.group, request.today)),
        request.narrowedTo,
      ),
      putAwayCount: 0,
      title: groupTitles[place.group],
    }))
    .with({ kind: 'topic' }, (place) => ({
      memories: sortNewest(known.filter((memory) => isInTopic(memory.topic, place.topic))),
      putAwayCount: 0,
      selectedID: place.topic,
      title: place.topic.split('/').at(-1) ?? '',
      topics: collectTopicsInside(known, place.topic),
    }))
    .exhaustive();
}

function narrowList(memories: readonly RememberedMemory[], narrowedTo: string) {
  const topics = collectTopics(memories);
  const isHeld = topics.some((topic) => topic.id === narrowedTo);

  return {
    memories: isHeld ? memories.filter((memory) => isInTopic(memory.topic, narrowedTo)) : memories,
    selectedID: isHeld ? narrowedTo : '',
    topics: [{ count: memories.length, id: '', name: 'Everything' }, ...topics],
  };
}

function sortNewest(memories: readonly RememberedMemory[]): RememberedMemory[] {
  return memories.toSorted((first, second) => second.learnedAt.localeCompare(first.learnedAt));
}
